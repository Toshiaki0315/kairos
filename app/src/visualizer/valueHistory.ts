import type { HistorySample } from './TopicMonitor';

/** One value of a topic: null where the message had none (rosbridge sends inf and NaN as null). */
export interface ValuePoint {
  /** Milliseconds, the caller's clock. */
  time: number;
  value: number | null;
}

/** Longer lists (the beams of a LaserScan, a covariance) are not offered one number at a time. */
const MAX_LIST = 4;
/** A topic sent once a second still makes one line; a longer silence breaks it. */
const GAP_MS = 1_500;
/** What a message is about, for the types whose first number is something else. */
const MAIN_FIELDS = ['data', 'range'];

/** The paths (`linear.x`, `position[0]`) of the numbers and booleans in a message, without its header. */
export function numericFields(message: unknown): string[] {
  const fields: string[] = [];
  const visit = (value: unknown, path: string) => {
    if (typeof value === 'number' || typeof value === 'boolean' || (value === null && path !== '')) {
      fields.push(path);
    } else if (Array.isArray(value)) {
      if (value.length <= MAX_LIST) value.forEach((item, i) => visit(item, `${path}[${i}]`));
    } else if (typeof value === 'object' && value !== null) {
      for (const [key, item] of Object.entries(value)) {
        if (key !== 'header') visit(item, path === '' ? key : `${path}.${key}`);
      }
    }
  };
  visit(message, '');
  return fields;
}

/** The field to show until another one is picked. */
export function defaultField(fields: readonly string[]): string | null {
  return MAIN_FIELDS.find((field) => fields.includes(field)) ?? fields[0] ?? null;
}

function rawAt(message: unknown, field: string): unknown {
  const keys = field.split(/[.[\]]+/).filter((key) => key !== '');
  return keys.reduce<unknown>((at, key) => (at as Record<string, unknown> | null | undefined)?.[key], message);
}

/** The number at a path made by numericFields; a boolean reads as 1 or 0. */
export function valueAt(message: unknown, field: string): number | null {
  const value = rawAt(message, field);
  if (typeof value === 'boolean') return value ? 1 : 0;
  return typeof value === 'number' ? value : null;
}

export function isBooleanField(history: readonly HistorySample[], field: string): boolean {
  return typeof rawAt(history.at(-1)?.message, field) === 'boolean';
}

export function pointsOf(history: readonly HistorySample[], field: string): ValuePoint[] {
  return history.map(({ time, message }) => ({ time, value: valueAt(message, field) }));
}

/** The stretches to draw as one line each: they break at a silence and where there was no value. */
export function segments(points: readonly ValuePoint[]): { time: number; value: number }[][] {
  const result: { time: number; value: number }[][] = [];
  let current: { time: number; value: number }[] = [];
  for (const { time, value } of points) {
    const last = current.at(-1);
    if (value === null || (last && time - last.time > GAP_MS)) {
      if (current.length > 0) result.push(current);
      current = [];
    }
    if (value !== null) current.push({ time, value });
  }
  if (current.length > 0) result.push(current);
  return result;
}

/** Round numbers, three to five of them, that span low to high. */
export function ticks(low: number, high: number): number[] {
  if (low === high) {
    const room = Math.abs(low) / 2 || 1;
    return ticks(low - room, high + room);
  }
  const raw = (high - low) / 3;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((n) => n * power).find((s) => s >= raw * (1 - 1e-9))!;
  const first = Math.floor(low / step + 1e-9);
  const last = Math.ceil(high / step - 1e-9);
  // Through a fixed number of digits, so 3 * 0.2 reads 0.6 and not 0.6000000000000001.
  return Array.from({ length: last - first + 1 }, (_, i) => Number(((first + i) * step).toPrecision(12)));
}
