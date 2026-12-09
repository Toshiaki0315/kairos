import { describe, it, expect } from 'vitest';
import { fromParameterValue, toParameterValue } from './parameters';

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
