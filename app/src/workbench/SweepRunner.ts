import { errorMessage } from '../emulator/errors';
import { SAFETY_CONTROLLER_DEVICE } from '../ros/devices';
import type { ParameterValue, RosClient } from '../ros/types';
import { SWEEPS, type Sweep, type SweepParameter } from './sweep';
import { changedConditions, type Trial, type TrialSettings } from './trial';
import { SLIDERS_MS, TrialRunner } from './TrialRunner';
import type { TrialConditions } from './trialConditions';

const NODE = `/${SAFETY_CONTROLLER_DEVICE}`;
/** A node that has not answered by now (ms) is not going to, as when the connection is gone. */
const ANSWER_MS = 3000;

export interface SweepPlan {
  settings: TrialSettings;
  parameter: SweepParameter;
  values: number[];
  readConditions: () => Promise<TrialConditions>;
  /** Told of the sweep when it begins, with each change of a trial, and when it ends. */
  onChange: (sweep: Sweep) => void;
  onRunStart?: () => void;
}

/** Carries out a sweep: sets a value, tries it, goes on to the next, and puts back what was set before. */
export class SweepRunner {
  private sweep: Sweep;
  private trial: TrialRunner | null = null;
  private stopReason: string | null = null;
  /** The value set last; whether it arrived is not certain. */
  private written: number | null = null;

  constructor(
    private readonly client: RosClient,
    private readonly plan: SweepPlan,
  ) {
    const { settings, parameter, values } = plan;
    this.sweep = { startedAt: new Date(), settings, parameter, values, steps: [], state: 'running', reason: null };
  }

  /** Resolves when all values were tried or it was stopped, and the old value is back. */
  async run(): Promise<void> {
    const { label } = SWEEPS[this.plan.parameter];
    this.change({});
    await new Promise((resolve) => setTimeout(resolve, SLIDERS_MS));
    let before: ParameterValue | undefined;
    try {
      before = await this.read();
    } catch (e) {
      this.stop(`いまの${label}を読めません: ${errorMessage(e)}`);
    }
    if (typeof before !== 'number') this.stop(`いまの${label}を読めません`);
    for (const value of this.plan.values) {
      if (this.stopReason !== null) break;
      await this.tryValue(value);
    }
    const left = typeof before === 'number' && this.written !== null ? await this.putBack(before) : null;
    const reasons = [this.stopReason, left].filter((reason) => reason !== null);
    this.change({ state: this.stopReason === null ? 'done' : 'stopped', reason: reasons.length > 0 ? reasons.join('。') : null });
  }

  /** Ends the sweep; the runs that ended until here are kept. The first reason counts. */
  stop(reason: string): void {
    this.stopReason ??= reason;
    this.trial?.stop(reason);
  }

  private async tryValue(value: number): Promise<void> {
    const { label } = SWEEPS[this.plan.parameter];
    this.written = value;
    try {
      await this.write(value);
    } catch (e) {
      this.stop(`${label}を変えられません: ${errorMessage(e)}`);
    }
    if (this.stopReason !== null) return;
    const earlier = this.sweep.steps;
    const runner = new TrialRunner(this.client, {
      id: earlier.length,
      settings: this.plan.settings,
      readConditions: this.plan.readConditions,
      onRunStart: this.plan.onRunStart,
      onChange: (trial) => {
        this.change({ steps: [...earlier, { value, trial }] });
        this.compare(trial);
        if (trial.state === 'stopped') this.stop(trial.reason ?? '中止しました');
      },
    });
    this.trial = runner;
    await runner.run();
    this.trial = null;
  }

  /** Values tried under different conditions cannot be compared. */
  private compare(trial: Trial): void {
    const first = this.sweep.steps[0].trial;
    if (trial.state !== 'running' || trial.conditions.length === 0 || first.id === trial.id) return;
    const { label } = SWEEPS[this.plan.parameter];
    const changed = changedConditions(first.conditions, trial.conditions).filter((name) => name !== label);
    if (changed.length > 0) this.stop(`試験の途中で設定が変わりました（${changed.join('・')}）`);
  }

  /** Sets what was set before, unless someone set something else meanwhile. Returns why it could not. */
  private async putBack(before: number): Promise<string | null> {
    const { label, unit } = SWEEPS[this.plan.parameter];
    try {
      if ((await this.read()) === this.written) await this.write(before);
      return null;
    } catch {
      return `${label}を ${before} ${unit} に戻せませんでした。安全制御のカードで確かめてください`;
    }
  }

  private read(): Promise<ParameterValue | undefined> {
    return answered(this.client.getParameter(NODE, this.plan.parameter));
  }

  private write(value: number): Promise<void> {
    return answered(this.client.setParameter(NODE, this.plan.parameter, value));
  }

  private change(changes: Partial<Sweep>): void {
    this.sweep = { ...this.sweep, ...changes };
    this.plan.onChange(this.sweep);
  }
}

/** What `call` comes to, or an error when no answer comes. */
async function answered<T>(call: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const silence = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('応答がありません')), ANSWER_MS);
  });
  try {
    return await Promise.race([call, silence]);
  } finally {
    clearTimeout(timer);
  }
}
