import type { ParameterValue } from './types';

/** rcl_interfaces/msg/ParameterType constants used by KaiRos. */
export const ParameterType = {
  NOT_SET: 0,
  BOOL: 1,
  INTEGER: 2,
  DOUBLE: 3,
  STRING: 4,
  STRING_ARRAY: 9,
} as const;

/** Shape of rcl_interfaces/msg/ParameterValue as serialized by rosbridge. */
export interface RosParameterValue {
  type: number;
  bool_value?: boolean;
  integer_value?: number;
  double_value?: number;
  string_value?: string;
  string_array_value?: string[];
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
