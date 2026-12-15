import {
  CONDITION_NAMES,
  csvHead,
  csvReason,
  csvRuns,
  RUN_COLUMNS,
  summarize,
  toCsv,
  VERDICT_LABELS,
  type Condition,
  type Trial,
  type TrialSettings,
} from './trial';

/**
 * A sweep: a trial for each of several values of one thing the safety controller goes by, to
 * see where the share of the runs that pass changes. See docs/SWEEP_SPEC.md.
 */
export type SweepParameter = 'threshold' | 'sensor_timeout';

interface SweepRange {
  /** What it is called, on the form and among the conditions of a trial. */
  label: string;
  unit: string;
  /** What the card of the controller lets one set. */
  min: number;
  max: number;
  step: number;
}

export const SWEEPS: Record<SweepParameter, SweepRange> = {
  threshold: { label: CONDITION_NAMES.threshold, unit: 'cm', min: 0, max: 100, step: 1 },
  sensor_timeout: { label: CONDITION_NAMES.sensorTimeout, unit: '秒', min: 0.1, max: 5, step: 0.1 },
};

const MOST_VALUES = 20;

/** One value that was tried, and how it went. */
export interface SweepStep {
  value: number;
  trial: Trial;
}

export interface Sweep {
  startedAt: Date;
  /** `count` is how many runs each value gets. */
  settings: TrialSettings;
  parameter: SweepParameter;
  values: number[];
  /** As far as it came; the last one may still be going on. */
  steps: SweepStep[];
  state: 'running' | 'done' | 'stopped';
  /** Why it was stopped, or what else there is to know. */
  reason: string | null;
}

/** Steps of a tenth do not add up exactly. */
const tidy = (value: number) => Math.round(value * 1000) / 1000;

/** The values from `from` up to `to`, or null when that is not something to try. */
export function sweepValues(parameter: SweepParameter, from: number, to: number, step: number): number[] | null {
  const { min, max, step: finest } = SWEEPS[parameter];
  if (![from, to, step].every(Number.isFinite) || from < min || to > max || step < finest) return null;
  const count = Math.floor(tidy((to - from) / step)) + 1;
  if (count < 2 || count > MOST_VALUES) return null;
  return Array.from({ length: count }, (_, i) => tidy(from + i * step));
}

/** Of a normal distribution, 95% lies this many standard deviations around the middle. */
const Z = 1.96;

/** Between what shares the true one lies with 95% confidence (the Wilson score interval). */
export function passRange(passed: number, total: number): [number, number] {
  const share = passed / total;
  const spread = Z ** 2 / total;
  const middle = share + spread / 2;
  const reach = Z * Math.sqrt((share * (1 - share)) / total + spread / (4 * total));
  return [Math.max(0, (middle - reach) / (1 + spread)), Math.min(1, (middle + reach) / (1 + spread))];
}

/** What stayed the same for all values. */
export function commonConditions({ parameter, steps }: Sweep): Condition[] {
  return (steps[0]?.trial.conditions ?? []).filter(([name]) => name !== SWEEPS[parameter].label);
}

/** The sweep as a CSV file: what was set, a line per value, and then a line per run. */
export function sweepCsv(sweep: Sweep): string {
  const { label, unit } = SWEEPS[sweep.parameter];
  const column = `${label} (${unit})`;
  return toCsv([
    ...csvHead(sweep.startedAt, sweep.settings),
    ['変えたもの', column],
    ...commonConditions(sweep),
    ...csvReason(sweep.reason),
    [],
    [column, '回数', VERDICT_LABELS.pass, VERDICT_LABELS.hit, VERDICT_LABELS.near, VERDICT_LABELS.endless, VERDICT_LABELS.halted, VERDICT_LABELS.cut, '最小のすき間 (cm)'],
    ...sweep.steps.map(({ value, trial }) => {
      const { passed, total, failures, lowest } = summarize(trial);
      return [value, total, passed, failures.hit, failures.near, failures.endless, failures.halted, failures.cut, lowest === null ? '' : (lowest[0] * 100).toFixed(1)];
    }),
    [],
    [column, ...RUN_COLUMNS],
    ...sweep.steps.flatMap(({ value, trial }) => csvRuns(trial.runs).map((line) => [value, ...line])),
  ]);
}
