import type { ParameterValue } from './types';

/** rcl_interfaces/msg/ParameterType constants used by KaiRos. */
export const ParameterType = {
  NOT_SET: 0,
  BOOL: 1,
  INTEGER: 2,
  DOUBLE: 3,
} as const;

/** Shape of rcl_interfaces/msg/ParameterValue as serialized by rosbridge. */
export interface RosParameterValue {
  type: number;
  bool_value?: boolean;
  integer_value?: number;
  double_value?: number;
  [field: string]: unknown;
}

export function toParameterValue(value: ParameterValue): RosParameterValue {
  return typeof value === 'boolean'
    ? { type: ParameterType.BOOL, bool_value: value }
    : { type: ParameterType.DOUBLE, double_value: value };
}

export function fromParameterValue(value: RosParameterValue | undefined): ParameterValue | undefined {
  switch (value?.type) {
    case ParameterType.BOOL:
      return value.bool_value;
    case ParameterType.INTEGER:
      return value.integer_value;
    case ParameterType.DOUBLE:
      return value.double_value;
    default:
      return undefined;
  }
}
