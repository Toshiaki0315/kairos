import { describe, expect, it } from 'vitest';
import { advanceAngle, describeMotion, DEGREES_PER_SECOND_PER_UNIT, isSignalLost } from './motor';

describe('advanceAngle', () => {
  it('rotates proportionally to linear.x and elapsed time', () => {
    expect(advanceAngle(0, 0.5, 0.1)).toBeCloseTo(DEGREES_PER_SECOND_PER_UNIT * 0.05);
    expect(advanceAngle(0, 1.0, 0.1)).toBeCloseTo(2 * advanceAngle(0, 0.5, 0.1));
  });

  it('does not move when stopped', () => {
    expect(advanceAngle(123, 0, 1)).toBe(123);
  });

  it('stays where it is while the speed is no number', () => {
    expect(advanceAngle(123, NaN, 0.1)).toBe(123);
  });

  it('wraps into the 0-360 range in both directions', () => {
    expect(advanceAngle(350, 0.5, 1)).toBeGreaterThanOrEqual(0);
    expect(advanceAngle(350, 0.5, 1)).toBeLessThan(360);
    expect(advanceAngle(10, -0.5, 1)).toBeGreaterThanOrEqual(0);
  });
});

describe('describeMotion', () => {
  it('labels stop, forward and reverse', () => {
    expect(describeMotion(0)).toBe('停止');
    expect(describeMotion(0.5)).toBe('前進');
    expect(describeMotion(-0.2)).toBe('後退');
    expect(describeMotion(NaN)).toBe('値なし');
  });
});

describe('isSignalLost', () => {
  it('is lost before the first command and once commands stop for longer than the timeout', () => {
    expect(isSignalLost(null, 1000)).toBe(true);
    expect(isSignalLost(1000, 1500)).toBe(false);
    expect(isSignalLost(1000, 1501)).toBe(true);
  });
});
