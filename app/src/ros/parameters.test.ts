import { describe, it, expect } from 'vitest';
import { ParameterType, fromParameterValue, listParameters, parameterTypeName, toParameterValue } from './parameters';
import { FakeRosClient } from './testing/FakeRosClient';

describe('toParameterValue', () => {
  it('encodes booleans as PARAMETER_BOOL', () => {
    expect(toParameterValue(true)).toEqual({ type: 1, bool_value: true });
  });

  it('encodes strings and string arrays', () => {
    expect(toParameterValue('/my_topic')).toEqual({ type: 4, string_value: '/my_topic' });
    expect(toParameterValue(['/a'])).toEqual({ type: 9, string_array_value: ['/a'] });
    expect(toParameterValue([])).toEqual({ type: 9, string_array_value: [] });
  });

  it('encodes numbers as PARAMETER_DOUBLE, including whole numbers', () => {
    expect(toParameterValue(10)).toEqual({ type: 3, double_value: 10 });
    expect(toParameterValue(42.5)).toEqual({ type: 3, double_value: 42.5 });
  });
});

describe('fromParameterValue', () => {
  it('decodes bool, integer and double values', () => {
    expect(fromParameterValue({ type: 1, bool_value: false })).toBe(false);
    expect(fromParameterValue({ type: 2, integer_value: 7 })).toBe(7);
    expect(fromParameterValue({ type: 3, double_value: 25.5 })).toBe(25.5);
  });

  it('decodes strings and string arrays', () => {
    expect(fromParameterValue({ type: 4, string_value: '~/distance' })).toBe('~/distance');
    expect(fromParameterValue({ type: 9, string_array_value: ['/a', '/b'] })).toEqual(['/a', '/b']);
  });

  it('returns undefined for unset or unsupported types', () => {
    expect(fromParameterValue({ type: 0 })).toBeUndefined();
    expect(fromParameterValue({ type: 5, byte_array_value: [1] })).toBeUndefined();
    expect(fromParameterValue(undefined)).toBeUndefined();
  });
});

describe('listParameters', () => {
  it('reads the names, types and values of every parameter of a node, sorted by name', async () => {
    const client = new FakeRosClient();
    client.services.set('/sensors/front/list_parameters', () => ({
      result: { names: ['topic', 'distance', 'use_sim_time', 'rate'], prefixes: [] },
    }));
    client.services.set('/sensors/front/get_parameters', (request) => {
      const values: Record<string, unknown> = {
        topic: { type: ParameterType.STRING, string_value: '~/distance' },
        distance: { type: ParameterType.DOUBLE, double_value: 50 },
        use_sim_time: { type: ParameterType.BOOL, bool_value: false },
        rate: { type: ParameterType.INTEGER_ARRAY, integer_array_value: [1, 2] },
      };
      return { values: (request.names as string[]).map((name) => values[name]) };
    });

    const parameters = await listParameters(client, '/sensors/front');

    expect(client.callService).toHaveBeenCalledWith('/sensors/front/list_parameters', 'rcl_interfaces/srv/ListParameters', {
      prefixes: [],
      depth: 0,
    });
    expect(parameters).toEqual([
      { name: 'distance', type: ParameterType.DOUBLE, value: 50 },
      { name: 'rate', type: ParameterType.INTEGER_ARRAY, value: [1, 2] },
      { name: 'topic', type: ParameterType.STRING, value: '~/distance' },
      { name: 'use_sim_time', type: ParameterType.BOOL, value: false },
    ]);
  });
});

describe('listParameters with a parameter that has no value yet', () => {
  it('reads the others one by one and takes the declared type of the unset one', async () => {
    // rclpy answers get_parameters with no values at all when one of the names is declared without a value.
    const client = new FakeRosClient();
    const values: Record<string, unknown> = {
      threshold: { type: ParameterType.DOUBLE, double_value: 20 },
      enabled: { type: ParameterType.BOOL, bool_value: true },
    };
    client.services.set('/safety_controller/list_parameters', () => ({
      result: { names: ['threshold', 'extra_sensor_topics', 'enabled'], prefixes: [] },
    }));
    client.services.set('/safety_controller/get_parameters', (request) => {
      const names = request.names as string[];
      return { values: names.every((n) => n in values) ? names.map((n) => values[n]) : [] };
    });
    client.services.set('/safety_controller/describe_parameters', (request) => ({
      descriptors: (request.names as string[]).map((name) => ({ name, type: ParameterType.STRING_ARRAY })),
    }));

    const parameters = await listParameters(client, '/safety_controller');

    expect(parameters).toEqual([
      { name: 'enabled', type: ParameterType.BOOL, value: true },
      { name: 'extra_sensor_topics', type: ParameterType.STRING_ARRAY, value: undefined },
      { name: 'threshold', type: ParameterType.DOUBLE, value: 20 },
    ]);
    expect(client.callService).toHaveBeenCalledWith(
      '/safety_controller/describe_parameters',
      'rcl_interfaces/srv/DescribeParameters',
      { names: ['extra_sensor_topics'] },
    );
  });
});

describe('parameterTypeName', () => {
  it('names the ROS parameter types', () => {
    expect(parameterTypeName(ParameterType.DOUBLE)).toBe('double');
    expect(parameterTypeName(ParameterType.STRING_ARRAY)).toBe('string[]');
    expect(parameterTypeName(42)).toBe('不明 (42)');
  });
});
