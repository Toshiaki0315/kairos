import { describe, expect, it } from 'vitest';
import { defaultField, isBooleanField, numericFields, pointsOf, segments, ticks, valueAt } from './valueHistory';

const twist = (x: number) => ({ linear: { x, y: 0, z: 0 }, angular: { x: 0, y: 0, z: 0 } });

describe('numericFields', () => {
  it('names each number and boolean in a message by its path', () => {
    expect(numericFields({ data: 25 })).toEqual(['data']);
    expect(numericFields({ data: true })).toEqual(['data']);
    expect(numericFields(twist(0.5))).toEqual(['linear.x', 'linear.y', 'linear.z', 'angular.x', 'angular.y', 'angular.z']);
  });

  it('goes into short lists, such as the joints of a JointState', () => {
    expect(numericFields({ name: ['left', 'right'], position: [1, 2], velocity: [3, 4], effort: [] })).toEqual([
      'position[0]',
      'position[1]',
      'velocity[0]',
      'velocity[1]',
    ]);
  });

  it('leaves out long lists, such as the beams of a LaserScan or a covariance, and the header', () => {
    const header = { stamp: { sec: 1, nanosec: 2 }, frame_id: 'base' };
    const covariance = Array.from({ length: 9 }, () => 0);
    expect(numericFields({ header, range_max: 10, ranges: Array.from({ length: 360 }, () => 1), covariance })).toEqual(['range_max']);
  });

  it('keeps a field that is null now: rosbridge sends inf and NaN as null', () => {
    expect(numericFields({ range: null, max_range: 4 })).toEqual(['range', 'max_range']);
  });

  it('finds none in text, or in no message at all', () => {
    expect(numericFields({ data: 'red' })).toEqual([]);
    expect(numericFields(null)).toEqual([]);
  });
});

describe('defaultField', () => {
  it('is the value the message is about, where that is not its first number', () => {
    expect(defaultField(['radiation_type', 'field_of_view', 'min_range', 'max_range', 'range'])).toBe('range');
    expect(defaultField(['position[0]', 'velocity[0]'])).toBe('position[0]');
    expect(defaultField([])).toBeNull();
  });
});

describe('valueAt', () => {
  it('reads a number by its path, and a boolean as 1 or 0', () => {
    expect(valueAt(twist(0.5), 'linear.x')).toBe(0.5);
    expect(valueAt({ velocity: [3, 4] }, 'velocity[1]')).toBe(4);
    expect(valueAt({ data: true }, 'data')).toBe(1);
    expect(valueAt({ data: false }, 'data')).toBe(0);
  });

  it('has no value where the message has none', () => {
    expect(valueAt({ range: null }, 'range')).toBeNull();
    expect(valueAt({ velocity: [] }, 'velocity[1]')).toBeNull();
    expect(valueAt({ data: 'red' }, 'data')).toBeNull();
  });
});

describe('isBooleanField', () => {
  it('goes by the messages that came', () => {
    expect(isBooleanField([{ time: 0, message: { data: true } }], 'data')).toBe(true);
    expect(isBooleanField([{ time: 0, message: { data: 1 } }], 'data')).toBe(false);
    expect(isBooleanField([], 'data')).toBe(false);
  });
});

describe('segments', () => {
  const at = (time: number, value: number | null) => ({ time, value });

  it('joins the values that keep coming', () => {
    const points = [at(0, 1), at(100, 2), at(200, 3)];
    expect(segments(points)).toEqual([points]);
  });

  it('breaks where nothing came for a while, so a silent topic does not look like a steady value', () => {
    expect(segments([at(0, 1), at(100, 2), at(3000, 3)])).toEqual([[at(0, 1), at(100, 2)], [at(3000, 3)]]);
  });

  it('still joins a topic sent once a second', () => {
    expect(segments([at(0, 1), at(1020, 2), at(2010, 3)])).toHaveLength(1);
  });

  it('breaks where a message had no value', () => {
    expect(segments([at(0, 1), at(100, null), at(200, 3)])).toEqual([[at(0, 1)], [at(200, 3)]]);
  });
});

describe('ticks', () => {
  it('are round numbers that span the values', () => {
    expect(ticks(3, 97)).toEqual([0, 50, 100]);
    expect(ticks(0, 0.5)).toEqual([0, 0.2, 0.4, 0.6]);
    expect(ticks(-0.3, 0.3)).toEqual([-0.4, -0.2, 0, 0.2, 0.4]);
  });

  it('leave room around a value that does not change', () => {
    for (const value of [0, 25, -3, 0.5]) {
      const [low, high] = [ticks(value, value)[0], ticks(value, value).at(-1)!];
      expect(low).toBeLessThan(value);
      expect(high).toBeGreaterThan(value);
    }
  });
});

describe('pointsOf', () => {
  it('takes one field of each message kept', () => {
    const history = [
      { time: 0, message: twist(0.5) },
      { time: 100, message: twist(0) },
    ];
    expect(pointsOf(history, 'linear.x')).toEqual([
      { time: 0, value: 0.5 },
      { time: 100, value: 0 },
    ]);
  });
});
