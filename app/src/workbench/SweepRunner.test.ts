import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeRosClient } from '../ros/testing/FakeRosClient';
import { serveGraph } from '../ros/testing/serveGraph';
import type { Sweep } from './sweep';
import { SweepRunner } from './SweepRunner';
import { readConditions } from './trialConditions';

const THRESHOLD = '/safety_controller:threshold';
const INPUT = '/diff_drives/rover/cmd_vel';
const pose = (x: number) => ({ pose: { pose: { position: { x, y: 0, z: 0 }, orientation: { x: 0, y: 0, z: 0, w: 1 } } } });

function setup(values = [20, 40, 60], count = 2) {
  const client = new FakeRosClient();
  serveGraph(client, { '/diff_drives/rover': [], '/safety_controller': [INPUT], '/world': [] });
  client.params.set(THRESHOLD, 35);
  client.params.set('/safety_controller:sensor_timeout', 1);
  client.params.set('/diff_drives/rover:max_acceleration', 0.5);
  client.params.set('/world:pillars', []);
  /** The stop distance at each start. */
  const starts: unknown[] = [];
  client.services.set('/world/start_run', () => {
    starts.push(client.params.get(THRESHOLD));
    return { success: true, message: 'started' };
  });
  const seen: Sweep[] = [];
  const runner = new SweepRunner(client, {
    settings: { base: 'rover', count, minGap: 0, timeLimit: 20, goal: 'stop' },
    parameter: 'threshold',
    values,
    readConditions: () => readConditions(client, 'rover'),
    onChange: (sweep) => seen.push(sweep),
  });
  /** Plays the stack: a base that hits the pillar with a stop distance below 50 cm. */
  const play = async (until: () => boolean) => {
    let x = 0;
    let runs = 0;
    for (let t = 0; t < 2000 && !until(); t++) {
      if (runs !== starts.length) {
        runs = starts.length;
        x = 0;
      }
      client.emit(INPUT, {});
      client.emit('/world/rover/clearance', { data: Math.max(0, 1 - x) });
      client.emit('/diff_drives/rover/ground_truth', pose(x));
      x = Math.min(Number(client.params.get(THRESHOLD)) < 50 ? 1 : 0.9, x + 0.1);
      await vi.advanceTimersByTimeAsync(100);
    }
  };
  return { client, starts, seen, runner, play, last: () => seen.at(-1)! };
}

const passes = (sweep: Sweep) => sweep.steps.map(({ value, trial }) => [value, trial.runs.filter((r) => r.verdict === 'pass').length, trial.runs.length]);

describe('SweepRunner', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('tries each value as often as asked, and then puts back what was set before', async () => {
    const { runner, play, last, starts, client, seen } = setup();
    const ended = runner.run();
    await play(() => last().state !== 'running');
    await ended;

    expect(starts).toEqual([20, 20, 40, 40, 60, 60]);
    expect(passes(last())).toEqual([[20, 0, 2], [40, 0, 2], [60, 2, 2]]);
    expect(last()).toMatchObject({ state: 'done', reason: null, parameter: 'threshold', values: [20, 40, 60] });
    expect(client.params.get(THRESHOLD)).toBe(35);
    // Each run is told of as it ends, not only each value.
    expect(seen.some((sweep) => sweep.state === 'running' && sweep.steps.at(-1)?.trial.runs.length === 1)).toBe(true);
  });

  it('keeps what it has when it is stopped, and puts back what was set before', async () => {
    const { runner, play, last, starts, client } = setup();
    const ended = runner.run();
    await play(() => starts.length === 3);
    runner.stop('中止しました');
    await ended;

    expect(last()).toMatchObject({ state: 'stopped', reason: '中止しました' });
    expect(passes(last())).toEqual([[20, 0, 2], [40, 0, 0]]);
    expect(client.params.get(THRESHOLD)).toBe(35);
    expect(starts).toHaveLength(3);
  });

  it('puts back what was set before also when it is stopped while a value is being set', async () => {
    const { runner, last, client, starts } = setup();
    const set = client.setParameter.getMockImplementation()!;
    client.setParameter.mockImplementation(async (node, name, value) => {
      await new Promise((resolve) => setTimeout(resolve, 100));
      return set(node, name, value);
    });
    const ended = runner.run();
    await vi.advanceTimersByTimeAsync(350);
    runner.stop('中止しました');
    await vi.advanceTimersByTimeAsync(1000);
    await ended;

    expect(starts).toEqual([]);
    expect(last()).toMatchObject({ state: 'stopped', steps: [] });
    expect(client.setParameter).toHaveBeenCalledTimes(2);
    expect(client.params.get(THRESHOLD)).toBe(35);
  });

  it('stops when the value is set by someone else on the way, and leaves theirs', async () => {
    const { runner, play, last, client, starts } = setup();
    const ended = runner.run();
    await play(() => starts.length === 1);
    client.params.set(THRESHOLD, 77);
    await play(() => last().state !== 'running');
    await ended;

    expect(last().state).toBe('stopped');
    expect(last().reason).toContain('停止距離');
    expect(client.params.get(THRESHOLD)).toBe(77);
  });

  it('stops when something else was set differently between two values', async () => {
    const { runner, play, last, client } = setup();
    const set = client.setParameter.getMockImplementation()!;
    client.setParameter.mockImplementation(async (node, name, value) => {
      if (value === 40) client.params.set('/diff_drives/rover:max_acceleration', 1);
      return set(node, name, value);
    });
    const ended = runner.run();
    await play(() => last().state !== 'running');
    await ended;

    expect(last().state).toBe('stopped');
    expect(last().reason).toContain('加速の限界');
    expect(last().steps[0].trial.runs).toHaveLength(2);
    expect(last().steps.slice(1).every(({ trial }) => trial.runs.length === 0)).toBe(true);
    expect(client.params.get(THRESHOLD)).toBe(35);
  });

  it('stops with the trial, as when the base does not set off', async () => {
    const { runner, last, client } = setup();
    const ended = runner.run();
    await vi.advanceTimersByTimeAsync(6000);
    await ended;

    expect(last().reason).toContain('動き出しません');
    expect(last().state).toBe('stopped');
    expect(client.params.get(THRESHOLD)).toBe(35);
  });

  it('does not begin when the value cannot be read or set', async () => {
    const unread = setup();
    unread.client.getParameter.mockRejectedValue(new Error('no such node'));
    await Promise.all([unread.runner.run(), vi.advanceTimersByTimeAsync(1000)]);
    expect(unread.last()).toMatchObject({ state: 'stopped', steps: [] });
    expect(unread.last().reason).toContain('no such node');

    const unset = setup();
    unset.client.failSetParameterWith = 'refused';
    await Promise.all([unset.runner.run(), vi.advanceTimersByTimeAsync(1000)]);
    expect(unset.last().reason).toContain('refused');
    expect(unset.starts).toEqual([]);
  });

  it('says what was set before when it cannot be put back, and does not wait for an answer for ever', async () => {
    const { runner, play, last, client, starts } = setup();
    const ended = runner.run();
    await play(() => starts.length === 1);
    client.getParameter.mockImplementation(() => new Promise(() => {}));
    client.setParameter.mockImplementation(() => new Promise(() => {}));
    runner.stop('ROS 2 とのつながりが切れました');
    await vi.advanceTimersByTimeAsync(5000);
    await ended;

    expect(last().state).toBe('stopped');
    expect(last().reason).toContain('つながりが切れました');
    expect(last().reason).toContain('停止距離を 35 cm に戻せませんでした');
    expect(vi.getTimerCount()).toBe(0);
  });
});
