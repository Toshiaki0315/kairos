import { useCallback, useEffect, useRef, useState } from 'react';
import type { RosClient } from '../ros/types';
import type { Sweep, SweepParameter } from './sweep';
import { SweepRunner } from './SweepRunner';
import type { Trial, TrialSettings } from './trial';
import { readConditions } from './trialConditions';
import { TrialRunner } from './TrialRunner';
import type { ClaimedNode } from './useNodeScripts';

/** The trial shown, and those before it that it can be compared with. */
const KEPT = 5;

/** A trial, or one that tried several values, that has ended. */
export type Tested = Trial | Sweep;

export interface Trials {
  /** The newest first. */
  trials: Trial[];
  /** Whether one is going on, or about to. */
  isRunning: boolean;
  /** With `node`, that one drives the base and is started anew for each run; otherwise what runs already. */
  start: (settings: TrialSettings, node?: ClaimedNode) => Promise<void>;
  /** The last one that tried several values. */
  sweep: Sweep | null;
  /** Tries each value as often as `settings` say. */
  startSweep: (settings: TrialSettings, parameter: SweepParameter, values: number[]) => Promise<void>;
  stop: () => void;
}

/**
 * Carries out one trial at a time and keeps the last few until the app is closed. A trial goes
 * on while its tab is hidden, and stops by itself when the connection or the base is gone.
 */
export function useTrials(
  client: RosClient,
  connected: boolean,
  /** Every node in the graph; null while the graph is not known. */
  nodes: readonly string[] | null,
  bases: readonly string[],
  onRunStart: () => void,
  /** Told of each trial and sweep when it has ended, done or stopped. */
  onTested?: (test: Tested) => void,
): Trials {
  const [trials, setTrials] = useState<Trial[]>([]);
  const [sweep, setSweep] = useState<Sweep | null>(null);
  const [base, setBase] = useState<string | null>(null);
  const runner = useRef<TrialRunner | SweepRunner | null>(null);
  const lastId = useRef(0);

  const carryOut = async <T extends Tested>(
    settings: TrialSettings,
    show: (test: T) => void,
    runnerFor: (onChange: (test: T) => void) => TrialRunner | SweepRunner,
  ) => {
    let last: T | null = null;
    const next = runnerFor((test) => {
      last = test;
      show(test);
    });
    runner.current = next;
    setBase(settings.base);
    await next.run();
    runner.current = null;
    setBase(null);
    if (last !== null) onTested?.(last);
  };
  const canStart = base === null && nodes !== null;

  const start = async (settings: TrialSettings, node?: ClaimedNode) => {
    if (!canStart) {
      node?.release();
      return;
    }
    lastId.current += 1;
    const id = lastId.current;
    await carryOut<Trial>(
      settings,
      (trial) => setTrials((before) => [trial, ...before.filter((other) => other.id !== id)].slice(0, KEPT)),
      (onChange) =>
        new TrialRunner(client, {
          id,
          settings,
          node,
          readConditions: () => readConditions(client, settings.base),
          onRunStart,
          onChange,
        }),
    );
    node?.release();
  };

  const startSweep = async (settings: TrialSettings, parameter: SweepParameter, values: number[]) => {
    if (!canStart) return;
    await carryOut<Sweep>(
      settings,
      setSweep,
      (onChange) =>
        new SweepRunner(client, {
          settings,
          parameter,
          values,
          readConditions: () => readConditions(client, settings.base),
          onRunStart,
          onChange,
        }),
    );
  };

  const lost =
    base === null ? null : !connected ? 'ROS 2 とのつながりが切れました' : nodes !== null && !bases.includes(base) ? `${base} がなくなりました` : null;
  useEffect(() => {
    if (lost !== null) runner.current?.stop(lost);
  }, [lost]);
  useEffect(() => () => runner.current?.stop('閉じました'), [client]);

  const stop = useCallback(() => runner.current?.stop('中止しました'), []);
  return { trials, isRunning: base !== null, start, sweep, startSweep, stop };
}
