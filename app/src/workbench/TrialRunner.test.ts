import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeRosClient } from '../ros/testing/FakeRosClient';
import type { Condition, Trial } from './trial';
import { TrialRunner } from './TrialRunner';

const TRUTH = '/diff_drives/rover/ground_truth';
const GAP = '/world/rover/clearance';
const INPUT = '/diff_drives/rover/cmd_vel';
const FACTS = { threshold: 20, maxAcceleration: 0.5, sensors: [] };
const pose = (x: number) => ({ pose: { pose: { position: { x, y: 0, z: 0 }, orientation: { x: 0, y: 0, z: 0, w: 1 } } } });

function setup(count = 3, read = async (): Promise<Condition[]> => [['停止距離', '20 cm']], silence = 0, problem: () => string | null = () => null) {
  const client = new FakeRosClient();
  const starts = vi.fn(() => ({ success: true, message: 'started' }));
  client.services.set('/world/start_run', starts as () => { success: boolean; message: string });
  const seen: Trial[] = [];
  const onRunStart = vi.fn();
  const runner = new TrialRunner(client, {
    id: 4,
    settings: { base: 'rover', count, minGap: 0, timeLimit: 20 },
    readConditions: async () => ({ conditions: await read(), facts: FACTS, silence, input: INPUT, problem: problem() }),
    onChange: (trial) => seen.push(trial),
    onRunStart,
  });
  /** One run as the stack plays it: from the start to `stop`, and there until the next one starts. */
  const drive = async (stop: number, lastCommand = Infinity) => {
    await vi.advanceTimersByTimeAsync(700);
    const started = starts.mock.calls.length;
    for (let x = 0, t = 0; t < 45 && starts.mock.calls.length === started; t++, x = Math.min(stop, x + 0.05)) {
      if (t < lastCommand) client.emit(INPUT, {});
      client.emit(GAP, { data: Math.max(0, 1.07 - x) });
      client.emit(TRUTH, pose(x));
      await vi.advanceTimersByTimeAsync(100);
    }
  };
  return { client, starts, seen, runner, drive, onRunStart, last: () => seen.at(-1)! };
}

describe('TrialRunner', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('starts one run after the other, and is done after the last', async () => {
    const { client, starts, runner, drive, last, onRunStart } = setup();
    const ended = runner.run();
    expect(last()).toMatchObject({ id: 4, state: 'running', runs: [], reason: null });

    await drive(0.9);
    expect(last().runs.map((r) => r.verdict)).toEqual(['pass']);
    expect(starts).toHaveBeenCalledTimes(2);
    await drive(1.07);
    await drive(0.8);
    await ended;

    expect(last().runs.map((r) => r.verdict)).toEqual(['pass', 'hit', 'pass']);
    expect(last()).toMatchObject({ state: 'done', reason: null });
    expect(starts).toHaveBeenCalledTimes(3);
    expect(onRunStart).toHaveBeenCalledTimes(3);
    expect(client.subscriberCount(TRUTH) + client.subscriberCount(GAP) + client.subscriberCount(INPUT)).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not take a base that waits for a silent sensor for one that has stopped', async () => {
    const { client, runner, last, starts } = setup(1, undefined, 2);
    const ended = runner.run();
    await vi.advanceTimersByTimeAsync(700);
    const stand = async (x: number, seconds: number) => {
      for (let t = 0; t < seconds * 10; t++) {
        client.emit(INPUT, {});
        client.emit(GAP, { data: 1.07 - x });
        client.emit(TRUTH, pose(x));
        await vi.advanceTimersByTimeAsync(100);
      }
    };
    await stand(0, 0.2);
    await stand(0.4, 3.5);
    expect(last().runs).toEqual([]);

    await stand(0.9, 4.5);
    await ended;

    expect(last().runs).toHaveLength(1);
    expect(last().runs[0].lowest).toBeCloseTo(0.17);
    expect(starts).toHaveBeenCalledTimes(1);
  });

  it('keeps the runs it has when it is stopped, and starts no other', async () => {
    const { client, starts, runner, drive, last } = setup();
    const ended = runner.run();
    await drive(0.9);

    runner.stop('「中止」を押した');
    await ended;
    const changes = last();
    await drive(0.9);

    expect(last()).toBe(changes);
    expect(last()).toMatchObject({ state: 'stopped', reason: '「中止」を押した' });
    expect(last().runs).toHaveLength(1);
    expect(starts).toHaveBeenCalledTimes(2);
    expect(client.subscriberCount(TRUTH)).toBe(0);
  });

  it('stops when a run cannot be started, with what the node said', async () => {
    const { client, runner, last } = setup();
    client.services.set('/world/start_run', () => ({ success: false, message: 'no diff drive to start' }));

    const ended = runner.run();
    await vi.advanceTimersByTimeAsync(400);
    await ended;

    expect(last()).toMatchObject({ state: 'stopped', runs: [] });
    expect(last().reason).toContain('no diff drive to start');
  });

  it('stops when the call itself fails, as when the connection ended', async () => {
    const { client, runner, last } = setup();
    client.services.set('/world/start_run', () => {
      throw new Error('not connected');
    });

    const ended = runner.run();
    await vi.advanceTimersByTimeAsync(400);
    await ended;

    expect(last().reason).toContain('not connected');
  });

  it('ends at once when stopped while a run is being started, whatever becomes of the call', async () => {
    const { client, runner, last } = setup();
    client.services.set('/world/start_run', () => new Promise(() => {}));
    const ended = runner.run();
    await vi.advanceTimersByTimeAsync(400);

    runner.stop('切れた');

    await ended;
    expect(last()).toMatchObject({ state: 'stopped', reason: '切れた' });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('reads what was set before the first run, and can be stopped while it does', async () => {
    const { runner, last, drive } = setup();
    void runner.run();
    await drive(0.9);
    expect(last()).toMatchObject({ conditions: [['停止距離', '20 cm']], facts: FACTS });
    runner.stop('もういい');

    const slow = setup(3, () => new Promise(() => {}));
    const ended = slow.runner.run();
    slow.runner.stop('切れた');
    await ended;
    expect(slow.starts).not.toHaveBeenCalled();
    expect(slow.last()).toMatchObject({ state: 'stopped', reason: '切れた' });
  });

  it('waits a moment before it reads them, as a slider just moved may not have reached the node', async () => {
    let threshold = '42 cm';
    const { runner, last, drive } = setup(1, async () => [['停止距離', threshold]]);
    const ended = runner.run();
    await vi.advanceTimersByTimeAsync(150);
    threshold = '60 cm';

    await drive(0.9);
    await ended;

    expect(last()).toMatchObject({ state: 'done', conditions: [['停止距離', '60 cm']] });
  });

  it('stops when something was set differently on the way, and leaves that run out', async () => {
    const values: Condition[] = [['停止距離', '20 cm'], ['加速の限界', 'なし']];
    const { runner, last, drive, starts } = setup(3, async () => [...values]);
    const ended = runner.run();
    await drive(0.9);
    values[0] = ['停止距離', '60 cm'];
    await drive(0.9);
    await ended;

    expect(last()).toMatchObject({ state: 'stopped', conditions: [['停止距離', '20 cm'], ['加速の限界', 'なし']] });
    expect(last().reason).toContain('停止距離');
    expect(last().reason).not.toContain('加速の限界');
    expect(last().runs).toHaveLength(1);
    expect(starts).toHaveBeenCalledTimes(2);
  });

  it('does not start while the commands of two nodes get mixed, or nobody sends any', async () => {
    const { runner, starts, last } = setup(3, undefined, 0, () => 'rover への指令が混ざります（A・B）');

    const ended = runner.run();
    await vi.advanceTimersByTimeAsync(400);
    await ended;

    expect(last()).toMatchObject({ state: 'stopped', runs: [], reason: 'rover への指令が混ざります（A・B）' });
    expect(starts).not.toHaveBeenCalled();
  });

  it('stops when another node begins to send on the way, and leaves that run out', async () => {
    let problem: string | null = null;
    const { runner, drive, last } = setup(3, undefined, 0, () => problem);
    const ended = runner.run();
    await drive(0.9);
    problem = 'rover への指令が混ざります（A・B）';
    await drive(0.9);
    await ended;

    expect(last().state).toBe('stopped');
    expect(last().reason).toContain('指令が混ざります');
    expect(last().reason).toContain('数えていません');
    expect(last().runs).toHaveLength(1);
  });

  it('counts a run in which the node that drives the base went away as failed, and then stops', async () => {
    let problem: string | null = null;
    const { runner, drive, last, starts } = setup(3, undefined, 0, () => problem);
    const ended = runner.run();
    await drive(0.9);
    problem = 'rover に指令を送るノードがありません';
    await drive(0.4, 5);
    await ended;

    expect(last()).toMatchObject({ state: 'stopped', reason: 'rover に指令を送るノードがありません' });
    expect(last().runs.map((run) => run.verdict)).toEqual(['pass', 'cut']);
    expect(starts).toHaveBeenCalledTimes(2);
  });

  it('goes on after a run in which the commands stopped for a while', async () => {
    const { runner, drive, last } = setup(2);
    const ended = runner.run();
    await drive(0.4, 5);
    await drive(0.9);
    await ended;

    expect(last().state).toBe('done');
    expect(last().runs.map((run) => run.verdict)).toEqual(['cut', 'pass']);
  });

  it('stops when what was set cannot be read', async () => {
    const { runner, starts, last } = setup(3, async () => Promise.reject(new Error('no such node')));

    const ended = runner.run();
    await vi.advanceTimersByTimeAsync(400);
    await ended;

    expect(last().reason).toContain('no such node');
    expect(starts).not.toHaveBeenCalled();
  });

  it('stops when the base does not set off', async () => {
    const { starts, runner, last } = setup();
    const ended = runner.run();

    await vi.advanceTimersByTimeAsync(6000);
    await ended;

    expect(last()).toMatchObject({ state: 'stopped', runs: [] });
    expect(last().reason).toMatch(/動き出しません/);
    expect(starts).toHaveBeenCalledTimes(1);
  });
});
