import { errorMessage } from '../emulator/errors';
import { clearanceTopic, diffDriveTopic, WORLD_NODE } from '../ros/devices';
import { MessageTypes, type Float32Message, type OdometryMessage, type TwistMessage } from '../ros/graph';
import type { RosClient } from '../ros/types';
import { poseOf } from './drivingWorld';
import { changedConditions, RunJudge, type RunEnd, type Trial, type TrialSettings } from './trial';
import type { TrialConditions } from './trialConditions';

const TICK_MS = 100;
/** A slider moved just before the trial began has reached its node by then. */
export const SLIDERS_MS = 300;

export interface TrialPlan {
  id: number;
  settings: TrialSettings;
  /** Reads what decides where the base stops, to go with the results. */
  readConditions: () => Promise<TrialConditions>;
  /** Told of the trial when it begins, after each run, and when it ends. */
  onChange: (trial: Trial) => void;
  /** Called each time the bases were put at the start. */
  onRunStart?: () => void;
}

/** Carries out a trial: starts a run, waits until it ended, notes how, and starts the next. */
export class TrialRunner {
  private trial: Trial;
  private judge: RunJudge | null = null;
  /** Ends the wait for what is going on now: a call to a node, or a run. */
  private wake: (() => void) | null = null;
  private ended: RunEnd | null = null;
  /** How long (s) the sensors on the base can be silent at a time. */
  private silence = 0;

  constructor(
    private readonly client: RosClient,
    private readonly plan: TrialPlan,
  ) {
    this.trial = {
      id: plan.id,
      startedAt: new Date(),
      settings: plan.settings,
      conditions: [],
      facts: null,
      runs: [],
      state: 'running',
      reason: null,
    };
  }

  /** Runs the trial; resolves when it is done or was stopped. */
  async run(): Promise<void> {
    const { base, count } = this.plan.settings;
    this.plan.onChange(this.trial);
    await this.pause(SLIDERS_MS);
    const read = await this.readConditions();
    if (read === null) return;
    if (read.problem !== null) {
      this.stop(read.problem);
      return;
    }
    this.silence = read.silence;
    this.change({ conditions: read.conditions, facts: read.facts });
    const hear = (end: (judge: RunJudge) => RunEnd | null) => this.hear(end);
    const unsubscribe = [
      this.client.subscribe<OdometryMessage>(diffDriveTopic(base, 'ground_truth'), MessageTypes.odometry, (message) =>
        hear((judge) => judge.pose(poseOf(message), Date.now())),
      ),
      this.client.subscribe<Float32Message>(clearanceTopic(base), MessageTypes.float32, (message) =>
        hear((judge) => judge.gap(message.data, Date.now())),
      ),
      this.client.subscribe<TwistMessage>(read.input, MessageTypes.twist, () => this.judge?.command(Date.now())),
    ];
    const timer = setInterval(() => hear((judge) => judge.tick(Date.now())), TICK_MS);
    try {
      while (this.isRunning && this.trial.runs.length < count) await this.oneRun();
    } finally {
      clearInterval(timer);
      for (const stop of unsubscribe) stop();
    }
    if (this.isRunning) this.change({ state: 'done' });
  }

  /** Ends the trial now; the runs that ended until here are kept. */
  stop(reason: string): void {
    if (!this.isRunning) return;
    this.judge = null;
    this.change({ state: 'stopped', reason });
    this.wake?.();
  }

  private get isRunning(): boolean {
    return this.trial.state === 'running';
  }

  private change(changes: Partial<Trial>): void {
    this.trial = { ...this.trial, ...changes };
    this.plan.onChange(this.trial);
  }

  private async oneRun(): Promise<void> {
    await this.unlessStopped(this.startRun());
    if (!this.isRunning) return;
    const over = this.nextWake();
    this.ended = null;
    this.judge = new RunJudge(this.plan.settings, Date.now(), this.silence);
    this.plan.onRunStart?.();
    await over;
    const ended = this.ended as RunEnd | null;
    if (!this.isRunning || ended === null) return;
    if (!ended.run) {
      this.stop(ended.problem);
      return;
    }
    const now = await this.readConditions();
    if (now === null) return;
    if (now.problem !== null) {
      // With its commands cut off it failed, and what drove it may be gone for that reason.
      const isCut = ended.run.verdict === 'cut';
      if (isCut) this.change({ runs: [...this.trial.runs, ended.run] });
      this.stop(isCut ? now.problem : `${now.problem}。このときの回は数えていません`);
      return;
    }
    const changed = changedConditions(this.trial.conditions, now.conditions);
    // Runs under two settings say nothing about either.
    if (changed.length > 0) this.stop(`試験の途中で設定が変わりました（${changed.join('・')}）。変わったときの回は数えていません`);
    else this.change({ runs: [...this.trial.runs, ended.run] });
  }

  private nextWake(): Promise<void> {
    return new Promise((resolve) => {
      this.wake = resolve;
    });
  }

  /** Waits for `task`; a call that is never answered must not keep a stopped trial from ending. */
  private async unlessStopped(task: Promise<void>): Promise<void> {
    await Promise.race([task, this.nextWake()]);
  }

  private async pause(ms: number): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    await this.unlessStopped(
      new Promise((resolve) => {
        timer = setTimeout(resolve, ms);
      }),
    );
    clearTimeout(timer);
  }

  /** What is set now, or null when the trial was stopped, as it is when that cannot be read. */
  private async readConditions(): Promise<TrialConditions | null> {
    if (!this.isRunning) return null;
    let read: TrialConditions | null = null;
    const reading = async () => {
      try {
        read = await this.plan.readConditions();
      } catch (e) {
        this.stop(`いまの設定を読めません: ${errorMessage(e)}`);
      }
    };
    await this.unlessStopped(reading());
    return this.isRunning ? read : null;
  }

  private async startRun(): Promise<void> {
    try {
      const { success, message } = await this.client.callService<{ success: boolean; message: string }>(
        `${WORLD_NODE}/start_run`,
        'std_srvs/srv/Trigger',
        {},
      );
      if (!success) this.stop(`走行を始められません: ${message}`);
    } catch (e) {
      this.stop(`走行を始められません: ${errorMessage(e)}`);
    }
  }

  private hear(end: (judge: RunJudge) => RunEnd | null): void {
    if (this.judge === null) return;
    this.ended = end(this.judge);
    if (this.ended === null) return;
    this.judge = null;
    this.wake?.();
  }
}
