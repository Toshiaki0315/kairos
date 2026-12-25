import type { ConsoleOutcome } from '../../electron/ipc';
import { errorMessage } from '../emulator/errors';
import { driversProblem } from '../ros/drivers';
import { clearanceTopic, diffDriveTopic, WORLD_NODE } from '../ros/devices';
import { MessageTypes, type Float32Message, type OdometryMessage, type TwistMessage } from '../ros/graph';
import type { RosClient } from '../ros/types';
import { answered } from './answered';
import { poseOf } from './drivingWorld';
import { changedConditions, CONDITION_NAMES, RunJudge, type RunEnd, type Trial, type TrialSettings } from './trial';
import type { TrialConditions } from './trialConditions';

const TICK_MS = 100;
/** A slider moved just before the trial began has reached its node by then. */
export const SLIDERS_MS = 300;
/** How long (ms) the graph may take to forget a node that was stopped, and how often to look. */
const FORGET_MS = 3000;
const LOOK_AGAIN_MS = 200;

/** How a node ended, and the last line it printed. */
export interface NodeEnd {
  outcome: ConsoleOutcome;
  lastLine: string;
}

/** A node that drives the base and is started anew for each run. */
export interface TrialNode {
  name: string;
  /** Its name with what tells one version of its code from another. */
  label: string;
  /** Resolves when the node has ended, by itself or stopped. */
  start: () => Promise<NodeEnd>;
  /** Resolves when the node is gone, with whether it was running. */
  stop: () => Promise<boolean>;
}

export interface TrialPlan {
  id: number;
  settings: TrialSettings;
  /** What drives the base, when the trial is to start and stop it; otherwise something that runs already. */
  node?: TrialNode;
  /** Reads what decides where the base stops, to go with the results. */
  readConditions: () => Promise<TrialConditions>;
  /** Told of the trial when it begins, after each run, and when it ends. */
  onChange: (trial: Trial) => void;
  /** Called each time the bases were put at the start. */
  onRunStart?: () => void;
}

/** How a node ended, in a few words. */
function endText({ outcome, lastLine }: NodeEnd): string {
  if (!outcome.ok) return outcome.error;
  const how = outcome.exitCode === null ? '強制終了' : `終了コード ${outcome.exitCode}`;
  return lastLine === '' ? how : `${how}: ${lastLine}`;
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
  /** How the plan's node ended in this run, when it did so by itself. */
  private nodeEnd: NodeEnd | null = null;
  /** What the plan's node is called in the graph; its code decides that. */
  private nodeInGraph: string | null = null;
  /** Aborted when the trial is stopped: the answers waited for then are no longer needed. */
  private readonly stopped = new AbortController();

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

  /** Runs the trial; resolves when it is done or was stopped, and its node as well. */
  async run(): Promise<void> {
    try {
      await this.carryOut();
    } finally {
      await this.plan.node?.stop();
    }
    if (this.isRunning) this.change({ state: 'done' });
  }

  /** Ends the trial now; the runs that ended until here are kept. */
  stop(reason: string): void {
    if (!this.isRunning) return;
    this.judge = null;
    this.change({ state: 'stopped', reason });
    this.stopped.abort();
    this.wake?.();
  }

  private get isRunning(): boolean {
    return this.trial.state === 'running';
  }

  private change(changes: Partial<Trial>): void {
    this.trial = { ...this.trial, ...changes };
    this.plan.onChange(this.trial);
  }

  private async carryOut(): Promise<void> {
    const { base, count } = this.plan.settings;
    this.plan.onChange(this.trial);
    await this.pause(SLIDERS_MS);
    const read = await this.readBeforeRuns();
    if (read === null) return;
    const problem = this.driversProblem(read.drivers);
    if (problem !== null) {
      this.stop(problem);
      return;
    }
    this.silence = read.silence;
    this.change({ conditions: read.conditions, facts: read.facts });
    const hear = (end: (judge: RunJudge) => RunEnd | null) => this.hear(end);
    // What is no number says nothing about the run; as 0 it would be a hit.
    const unsubscribe = [
      this.client.subscribe<OdometryMessage>(diffDriveTopic(base, 'ground_truth'), MessageTypes.odometry, (message) => {
        const pose = poseOf(message);
        if (pose !== null) hear((judge) => judge.pose(pose, Date.now()));
      }),
      this.client.subscribe<Float32Message>(clearanceTopic(base), MessageTypes.float32, ({ data: gap }) => {
        if (gap !== null) hear((judge) => judge.gap(gap, Date.now()));
      }),
      this.client.subscribe<TwistMessage>(read.input, MessageTypes.twist, () => this.judge?.command(Date.now())),
    ];
    const timer = setInterval(() => hear((judge) => judge.tick(Date.now())), TICK_MS);
    try {
      while (this.isRunning && this.trial.runs.length < count) await this.oneRun();
    } finally {
      clearInterval(timer);
      for (const stop of unsubscribe) stop();
    }
  }

  /** What is set before the first run, once the graph has forgotten the plan's node if that ran. */
  private async readBeforeRuns(): Promise<TrialConditions | null> {
    const wasRunning = await this.stopNode();
    let read = await this.readConditions();
    for (let waited = 0; wasRunning && read !== null && read.drivers.length > 0 && waited < FORGET_MS; waited += LOOK_AGAIN_MS) {
      await this.pause(LOOK_AGAIN_MS);
      read = await this.readConditions();
    }
    return read;
  }

  /** Why the commands that reach the base are not those of the one that is tried, or null when they are. */
  private driversProblem(drivers: readonly string[]): string | null {
    const { node, settings } = this.plan;
    if (!node) return driversProblem(settings.base, drivers);
    const others = [...new Set(drivers)].filter((driver) => driver !== this.nodeInGraph);
    return others.length === 0 ? null : driversProblem(settings.base, [node.name, ...others]);
  }

  private async stopNode(): Promise<boolean> {
    let wasRunning = false;
    const stopping = async () => {
      wasRunning = (await this.plan.node?.stop()) ?? false;
    };
    await this.unlessStopped(stopping());
    return wasRunning;
  }

  /** Starts the plan's node for the run that `judge` follows. One that fails before the base moves will do so each time. */
  private async startNode(node: TrialNode, judge: RunJudge): Promise<void> {
    const end = await node.start();
    if (this.judge !== judge) return;
    this.nodeEnd = end;
    if (!end.outcome.ok) this.stop(`${node.name} を実行できません: ${endText(end)}`);
    else if (!judge.hasSetOff) this.stop(`${node.name} が、車体が走り出す前に終わりました（${endText(end)}）`);
  }

  private async oneRun(): Promise<void> {
    const { node } = this.plan;
    // The node starts after the base is back, or it would see the pillar the last run ended at.
    await this.stopNode();
    if (!this.isRunning) return;
    await this.unlessStopped(this.startRun());
    if (!this.isRunning) return;
    const over = this.nextWake();
    this.ended = null;
    this.nodeEnd = null;
    const judge = new RunJudge(this.plan.settings, Date.now(), this.silence, node !== undefined);
    this.judge = judge;
    this.plan.onRunStart?.();
    if (node) void this.startNode(node, judge);
    await over;
    const ended = this.ended as RunEnd | null;
    if (!this.isRunning || ended === null) return;
    if (!ended.run) {
      this.stop(ended.problem);
      return;
    }
    const run = this.nodeEnd === null ? ended.run : { ...ended.run, note: endText(this.nodeEnd) };
    const now = await this.readConditions();
    if (now === null) return;
    if (node && this.nodeInGraph === null && now.drivers.length === 1) this.nodeInGraph = now.drivers[0];
    const problem = this.driversProblem(now.drivers);
    if (problem !== null) {
      // With its commands cut off it failed, and what drove it may be gone for that reason.
      const isGone = run.verdict === 'cut' && now.drivers.length === 0;
      if (isGone) this.change({ runs: [...this.trial.runs, run] });
      this.stop(isGone ? problem : `${problem}。このときの回は数えていません`);
      return;
    }
    const changed = changedConditions(this.trial.conditions, now.conditions);
    // Runs under two settings say nothing about either.
    if (changed.length > 0) this.stop(`試験の途中で設定が変わりました（${changed.join('・')}）。変わったときの回は数えていません`);
    else this.change({ runs: [...this.trial.runs, run] });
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
        read = await answered(this.plan.readConditions(), this.stopped.signal);
        const { node } = this.plan;
        // It is stopped when they are read first, and the graph calls it by another name.
        if (node) read = { ...read, conditions: [[CONDITION_NAMES.driver, node.label], ...read.conditions.filter(([name]) => name !== CONDITION_NAMES.driver)] };
      } catch (e) {
        this.stop(`いまの設定を読めません: ${errorMessage(e)}`);
      }
    };
    await this.unlessStopped(reading());
    return this.isRunning ? read : null;
  }

  private async startRun(): Promise<void> {
    try {
      const { success, message } = await answered(
        this.client.callService<{ success: boolean; message: string }>(`${WORLD_NODE}/start_run`, 'std_srvs/srv/Trigger', {}),
        this.stopped.signal,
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
