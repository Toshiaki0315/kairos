import type { Pose } from './drivingWorld';

/** What the base is to do: stop before it hits something, or keep going without hitting anything. */
export type Goal = 'stop' | 'go';

export const GOAL_LABELS: Record<Goal, string> = { stop: '止まる', go: '走り続ける' };

/**
 * A trial: the same run over and over, each time judged by whether the base stopped, or kept
 * going, without hitting anything. Why that takes /world/start_run is in docs/TRIAL_SPEC.md.
 */
export interface TrialSettings {
  base: string;
  /** How many runs. */
  count: number;
  /** The smallest gap (m) a run may leave; 0 asks only that it touches nothing. */
  minGap: number;
  /** How long (s) a run may take, or has to go on. */
  timeLimit: number;
  goal: Goal;
}

/**
 * pass, or why not: it touched something, came or stopped too near, did not stop, stopped
 * although it was to keep going, or stood only because no command came any more.
 */
export type Verdict = 'pass' | 'hit' | 'near' | 'endless' | 'halted' | 'cut';

export const VERDICT_LABELS: Record<Verdict, string> = {
  pass: '合格',
  hit: '衝突',
  near: 'すき間不足',
  endless: '止まらない',
  halted: '止まった',
  cut: '指令が途切れた',
};

export interface TrialRun {
  verdict: Verdict;
  /** The smallest gap (m). */
  lowest: number;
  /** From the start until it stopped or hit something, in s; null when it did neither. */
  seconds: number | null;
  /** How far (m) it went. */
  distance: number;
  /** What else there is to know, as how the node that drove it ended. */
  note?: string;
}

/** What was set when the trial began: what it is called and its value, e.g. 停止距離, 20 cm. */
export type Condition = [string, string];

/**
 * What the conditions are called. They are found again by name (to leave one out, or to tell
 * which one a sweep changes), so each name is written here only.
 */
export const CONDITION_NAMES = {
  /** What drives the base. */
  driver: '制御',
  threshold: '停止距離',
  sensorTimeout: '有効時間',
  stopOnSilence: '1 つでも途切れたら',
  maxAcceleration: '加速の限界',
  pillars: '柱',
} as const;

export interface SensorFacts {
  kind: 'ultrasonic' | 'lidar';
  name: string;
  /** In s. */
  delay: number;
  /** The share of the readings that get lost, and how long (s) at a time. */
  dropout: number;
  dropoutDuration: number;
  /** Whether nothing comes instead of a lost reading, rather than one of nothing there. */
  isSilent: boolean;
}

/** What was set, as numbers: for the missions, which ask for some of it. */
export interface TrialFacts {
  /** The stop distance in cm; null without a controller that uses it. */
  threshold: number | null;
  /** In m/s²; 0 for no limit. */
  maxAcceleration: number;
  /** The sensors on the base. */
  sensors: SensorFacts[];
}

/** The names of what is set differently in `now` than in `then`. */
export function changedConditions(then: readonly Condition[], now: readonly Condition[]): string[] {
  const [before, after] = [new Map(then), new Map(now)];
  return [...new Set([...before.keys(), ...after.keys()])].filter((name) => before.get(name) !== after.get(name));
}

export interface Trial {
  id: number;
  startedAt: Date;
  settings: TrialSettings;
  conditions: Condition[];
  /** null until they were read. */
  facts: TrialFacts | null;
  runs: TrialRun[];
  state: 'running' | 'done' | 'stopped';
  /** Why it was stopped. */
  reason: string | null;
}

/** How a run ended, or why the trial cannot go on. */
export type RunEnd = { run: TrialRun; problem?: undefined } | { run?: undefined; problem: string };

/** What comes this soon (ms) after the start can still be from before it. */
const SETTLE_MS = 300;
/**
 * A base that stood this long (ms) has stopped; with noise it can stand for a moment and go on.
 * One whose sensor went silent stands until it is heard again, so the silence comes on top.
 */
const STOOD_MS = 2000;
/**
 * A base whose last command is older than this (ms) when it has stopped was stopped by its own
 * watchdog, as when the node that drives it crashed. Silent sensors count as above: a node may
 * send a command only for each reading.
 */
const CUT_MS = 1000;
/** How long (ms) a node that was just started may take until its first command. */
const FIRST_COMMAND_MS = 15_000;
/** A base that has not set off by now (ms) is not going to. */
const SET_OFF_MS = 5000;
const SET_OFF_M = 0.05;
const SET_OFF_RAD = 0.2;
/** Less than this is no movement. */
const STILL_M = 0.002;
const STILL_RAD = 0.01;

/** Whether the base went at least `metres`, or turned at least `radians`. */
function movedBy(from: Pose, to: Pose, metres: number, radians: number): boolean {
  const turn = to.yaw - from.yaw;
  // Past half a turn the angle starts again from the other side.
  return Math.hypot(to.x - from.x, to.y - from.y) >= metres || Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) >= radians;
}

/** Follows one run by what is heard of the base, and says when it ended and how. Times are in ms. */
export class RunJudge {
  private first: Pose | null = null;
  private last: Pose | null = null;
  private movedAt = 0;
  private setOff = false;
  private commandedAt: number | null = null;
  private lowest: number | null = null;
  private distance = 0;
  /** When the time began to count; null while the first command is waited for. */
  private since: number | null;

  constructor(
    private readonly settings: TrialSettings,
    private readonly startedAt: number,
    /** How long (s) the sensors on the base can be silent at a time. */
    private readonly silence = 0,
    /** Whether what drives the base is only being started, so that the time counts from its first command. */
    isStarting = false,
  ) {
    this.since = isStarting ? null : startedAt;
  }

  /** Whether the base has moved from where it stood. */
  get hasSetOff(): boolean {
    return this.setOff;
  }

  /** A command for the base was heard. */
  command(now: number): void {
    if (this.isSettling(now)) return;
    this.commandedAt = now;
    this.since ??= now;
  }

  /** /world said how near the base came to something. */
  gap(gap: number, now: number): RunEnd | null {
    if (this.isSettling(now)) return null;
    this.lowest = Math.min(gap, this.lowest ?? gap);
    return gap <= 0 ? this.end('hit', now) : null;
  }

  /** The base is really at `pose`. */
  pose(pose: Pose, now: number): RunEnd | null {
    if (this.isSettling(now)) return null;
    this.first ??= pose;
    if (this.last === null || movedBy(this.last, pose, STILL_M, STILL_RAD)) {
      if (this.last !== null) this.distance += Math.hypot(pose.x - this.last.x, pose.y - this.last.y);
      this.last = pose;
      this.movedAt = now;
    }
    this.setOff ||= movedBy(this.first, pose, SET_OFF_M, SET_OFF_RAD);
    if (!this.setOff || now - this.movedAt < STOOD_MS + this.silence * 1000) return null;
    if (this.lowest === null) return { problem: `${this.settings.base} のすき間が届きません` };
    if (this.isCut(now)) return this.end('cut', this.movedAt);
    return this.end(this.settings.goal === 'go' ? 'halted' : this.byGap(this.lowest), this.movedAt);
  }

  /** Some time went by, whether anything was heard or not. */
  tick(now: number): RunEnd | null {
    if (this.since === null) {
      if (now - this.startedAt < FIRST_COMMAND_MS) return null;
      return {
        problem: `${this.settings.base} への指令が、ノードを起動してから ${FIRST_COMMAND_MS / 1000} 秒たっても届きません。送り先のトピックと、受け取るトピックを確かめてください`,
      };
    }
    const ran = now - this.since;
    if (!this.setOff && ran >= SET_OFF_MS + this.silence * 1000) {
      return {
        problem: `${this.settings.base} が動き出しません。安全制御が有効か、非常停止がかかっていないか、センサーの値が届いているか、自分のノードが動いているかを確かめてください`,
      };
    }
    if (ran < this.settings.timeLimit * 1000) return null;
    if (this.settings.goal === 'stop' || this.lowest === null) return this.end('endless', null);
    return this.end(this.isCut(now) ? 'cut' : this.byGap(this.lowest), null);
  }

  /** Whether the commands have stayed away for too long. */
  private isCut(now: number): boolean {
    return this.commandedAt === null || now - this.commandedAt > CUT_MS + this.silence * 1000;
  }

  private byGap(lowest: number): Verdict {
    return lowest >= this.settings.minGap ? 'pass' : 'near';
  }

  private isSettling(now: number): boolean {
    return now - this.startedAt < SETTLE_MS;
  }

  private end(verdict: Verdict, at: number | null): RunEnd {
    if (this.lowest === null) return { problem: `${this.settings.base} のすき間が届きません` };
    const seconds = at === null ? null : Math.max(0, at - (this.since ?? at)) / 1000;
    return { run: { verdict, lowest: this.lowest, seconds, distance: this.distance } };
  }
}

export interface TrialSummary {
  passed: number;
  total: number;
  failures: Record<Exclude<Verdict, 'pass'>, number>;
  /** The smallest and the largest of the runs' smallest gaps (m). */
  lowest: [number, number] | null;
  /** The shortest and the longest way (m) of a run. */
  distance: [number, number] | null;
}

const spanOf = (values: number[]): [number, number] | null => (values.length === 0 ? null : [Math.min(...values), Math.max(...values)]);

export function summarize({ runs }: Trial): TrialSummary {
  const count = (verdict: Verdict) => runs.filter((run) => run.verdict === verdict).length;
  return {
    passed: count('pass'),
    total: runs.length,
    failures: { hit: count('hit'), near: count('near'), endless: count('endless'), halted: count('halted'), cut: count('cut') },
    lowest: spanOf(runs.map((run) => run.lowest)),
    distance: spanOf(runs.map((run) => run.distance)),
  };
}

export const inCm = (metres: number) => (metres * 100).toFixed(1);

/** Why runs failed and how many each, or nothing when none did. */
export const failuresText = ({ failures }: TrialSummary) =>
  (['hit', 'near', 'endless', 'halted', 'cut'] as const)
    .filter((kind) => failures[kind] > 0)
    .map((kind) => `${VERDICT_LABELS[kind]} ${failures[kind]} 回`)
    .join('・');

/** What was set, on one line. The pillars are in the map anyway. */
export const conditionsText = (conditions: readonly Condition[]) =>
  conditions
    .filter(([name]) => name !== CONDITION_NAMES.pillars)
    .map(([name, value]) => `${name} ${value}`)
    .join('・');

/**
 * How large a part of the runs may still fail when `count` of them all passed: with more than
 * this, at least one would have failed 95 times out of 100.
 */
export function failureBound(count: number): number {
  return 1 - 0.05 ** (1 / count);
}

const two = (value: number) => String(value).padStart(2, '0');
export const timeOfDay = (at: Date) => [at.getHours(), at.getMinutes(), at.getSeconds()].map(two).join(':');
const day = (at: Date) => [at.getFullYear(), at.getMonth() + 1, at.getDate()].map(two).join('-');

/**
 * A spreadsheet reads a field that begins like this as a formula, and what a node printed can.
 * The apostrophe makes it text; a number below 0 stays a number.
 */
const FORMULA_START = /^[=+\-@\t\r]/;
const asText = (value: string | number) => {
  const text = String(value);
  return FORMULA_START.test(text) && !Number.isFinite(Number(text)) ? `'${text}` : text;
};
const csvField = (value: string | number) => {
  const text = asText(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};

/** At the front of a file it tells Excel that the Japanese text is UTF-8. */
const BYTE_ORDER_MARK = String.fromCharCode(0xfeff);

export type CsvLine = (string | number)[];
export const toCsv = (lines: CsvLine[]) => `${BYTE_ORDER_MARK}${lines.map((line) => `${line.map(csvField).join(',')}\r\n`).join('')}`;

/** What a CSV file begins with: when it was, and what was asked for. */
export const csvHead = (startedAt: Date, settings: TrialSettings): CsvLine[] => [
  ['開始', `${day(startedAt)} ${timeOfDay(startedAt)}`],
  ['車体', settings.base],
  ['残すすき間 (cm)', Math.round(settings.minGap * 1000) / 10],
  ['制限時間 (秒)', settings.timeLimit],
  ['合格の条件', GOAL_LABELS[settings.goal]],
];
export const csvReason = (reason: string | null): CsvLine[] => (reason === null ? [] : [['中止の理由', reason]]);
export const RUN_COLUMNS = ['回', '結果', '最小のすき間 (cm)', '止まるまで (秒)', '走った距離 (m)', '備考'];
export const csvRuns = (runs: readonly TrialRun[]): CsvLine[] =>
  runs.map((run, i) => [
    i + 1,
    VERDICT_LABELS[run.verdict],
    (run.lowest * 100).toFixed(1),
    run.seconds?.toFixed(1) ?? '',
    run.distance.toFixed(2),
    run.note ?? '',
  ]);

/** The trial as a CSV file: what was set, and then a line per run. */
export function trialCsv(trial: Trial): string {
  const { passed, total } = summarize(trial);
  return toCsv([
    ...csvHead(trial.startedAt, trial.settings),
    ...trial.conditions,
    ['結果', `${total} 回中 ${passed} 回合格`],
    ...csvReason(trial.reason),
    [],
    RUN_COLUMNS,
    ...csvRuns(trial.runs),
  ]);
}
