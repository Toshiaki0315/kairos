import type { ParameterValue, RosClient } from './types';

/** rcl_interfaces/msg/ParameterType constants used by KaiRos. */
export const ParameterType = {
  NOT_SET: 0,
  BOOL: 1,
  INTEGER: 2,
  DOUBLE: 3,
  STRING: 4,
  BYTE_ARRAY: 5,
  BOOL_ARRAY: 6,
  INTEGER_ARRAY: 7,
  DOUBLE_ARRAY: 8,
  STRING_ARRAY: 9,
} as const;

const TYPE_NAMES: Record<number, string> = {
  [ParameterType.NOT_SET]: '未設定',
  [ParameterType.BOOL]: 'bool',
  [ParameterType.INTEGER]: 'integer',
  [ParameterType.DOUBLE]: 'double',
  [ParameterType.STRING]: 'string',
  [ParameterType.BYTE_ARRAY]: 'byte[]',
  [ParameterType.BOOL_ARRAY]: 'bool[]',
  [ParameterType.INTEGER_ARRAY]: 'integer[]',
  [ParameterType.DOUBLE_ARRAY]: 'double[]',
  [ParameterType.STRING_ARRAY]: 'string[]',
};

export function parameterTypeName(type: number): string {
  return TYPE_NAMES[type] ?? `不明 (${type})`;
}

/** Shape of rcl_interfaces/msg/ParameterValue as serialized by rosbridge. */
export interface RosParameterValue {
  type: number;
  bool_value?: boolean;
  integer_value?: number;
  double_value?: number;
  string_value?: string;
  string_array_value?: string[];
  byte_array_value?: number[];
  bool_array_value?: boolean[];
  integer_array_value?: number[];
  double_array_value?: number[];
  [field: string]: unknown;
}

export function toParameterValue(value: ParameterValue): RosParameterValue {
  if (Array.isArray(value)) return { type: ParameterType.STRING_ARRAY, string_array_value: value };
  switch (typeof value) {
    case 'boolean':
      return { type: ParameterType.BOOL, bool_value: value };
    case 'string':
      return { type: ParameterType.STRING, string_value: value };
    default:
      return { type: ParameterType.DOUBLE, double_value: value };
  }
}

export function fromParameterValue(value: RosParameterValue | undefined): ParameterValue | undefined {
  switch (value?.type) {
    case ParameterType.BOOL:
      return value.bool_value;
    case ParameterType.INTEGER:
      return value.integer_value;
    case ParameterType.DOUBLE:
      return value.double_value;
    case ParameterType.STRING:
      return value.string_value;
    case ParameterType.STRING_ARRAY:
      return value.string_array_value;
    default:
      return undefined;
  }
}

/** Any parameter value, including the array types the GUI only displays. */
export type AnyParameterValue = ParameterValue | number[] | boolean[];

export interface NodeParameter {
  name: string;
  type: number;
  value: AnyParameterValue | undefined;
}

function anyParameterValue(value: RosParameterValue | undefined): AnyParameterValue | undefined {
  switch (value?.type) {
    case ParameterType.BYTE_ARRAY:
      return value.byte_array_value;
    case ParameterType.BOOL_ARRAY:
      return value.bool_array_value;
    case ParameterType.INTEGER_ARRAY:
      return value.integer_array_value;
    case ParameterType.DOUBLE_ARRAY:
      return value.double_array_value;
    default:
      return fromParameterValue(value);
  }
}

async function getValues(client: RosClient, node: string, names: string[]): Promise<(RosParameterValue | undefined)[]> {
  const { values } = await client.callService<{ values: RosParameterValue[] }>(
    `${node}/get_parameters`,
    'rcl_interfaces/srv/GetParameters',
    { names },
  );
  return values;
}

/** Declared types, for parameters that have no value yet. */
async function describeTypes(client: RosClient, node: string, names: string[]): Promise<number[]> {
  const { descriptors } = await client.callService<{ descriptors: { type: number }[] }>(
    `${node}/describe_parameters`,
    'rcl_interfaces/srv/DescribeParameters',
    { names },
  );
  return names.map((_, i) => descriptors[i]?.type ?? ParameterType.NOT_SET);
}

/**
 * Every parameter of `node` with its type and value. rclpy answers get_parameters with no values
 * at all when one name is declared without a value, so the values are then read one by one, and
 * the declared type of the unset ones comes from describe_parameters.
 */
export async function listParameters(client: RosClient, node: string): Promise<NodeParameter[]> {
  const listed = await client.callService<{ result: { names: string[] } }>(
    `${node}/list_parameters`,
    'rcl_interfaces/srv/ListParameters',
    { prefixes: [], depth: 0 },
  );
  const names = [...listed.result.names].sort();
  if (names.length === 0) return [];

  let values = await getValues(client, node, names);
  if (values.length !== names.length) {
    values = await Promise.all(names.map(async (name) => (await getValues(client, node, [name]))[0]));
  }
  const unset = names.filter((_, i) => (values[i]?.type ?? ParameterType.NOT_SET) === ParameterType.NOT_SET);
  const declared = new Map<string, number>();
  if (unset.length > 0) {
    const types = await describeTypes(client, node, unset);
    unset.forEach((name, i) => declared.set(name, types[i]));
  }

  return names.map((name, i) => ({
    name,
    type: declared.get(name) ?? values[i]?.type ?? ParameterType.NOT_SET,
    value: anyParameterValue(values[i]),
  }));
}
