import { describe, expect, it } from 'vitest';
import { fixed, orNaN } from './numbers';

describe('fixed', () => {
  it('writes a number with its digits and unit', () => {
    expect(fixed(1.234, 2)).toBe('1.23');
    expect(fixed(-0.5, 1, ' m/s')).toBe('-0.5 m/s');
    expect(fixed(0, 0, '°')).toBe('0°');
  });

  it('says that there is no value where ROS had NaN or an infinity', () => {
    expect(fixed(null, 2, ' m')).toBe('値なし');
    expect(fixed(undefined, 2)).toBe('値なし');
    expect(fixed(NaN, 2, ' m')).toBe('値なし');
    expect(fixed(Infinity, 2)).toBe('値なし');
  });
});

describe('orNaN', () => {
  it('keeps numbers, and lets what is calculated from a missing one be missing too', () => {
    expect(orNaN(0)).toBe(0);
    expect(orNaN(null)).toBeNaN();
    expect(orNaN(undefined) * 2).toBeNaN();
  });
});
