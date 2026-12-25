import type { RosFloat } from './graph';

/** What the app shows for a float that arrived but is no number; "—" is for one that never came. */
export const NO_VALUE = '値なし';

/** For calculating with a float from rosbridge: whatever comes of a missing one is NaN as well. */
export const orNaN = (value: RosFloat | undefined): number => value ?? NaN;

/** A float with `digits` decimals and its unit, or that there is none. */
export function fixed(value: RosFloat | undefined, digits: number, unit = ''): string {
  return Number.isFinite(value) ? `${value!.toFixed(digits)}${unit}` : NO_VALUE;
}
