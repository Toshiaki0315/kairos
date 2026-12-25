import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeRosClient } from '../ros/testing/FakeRosClient';
import type { Condition, Trial } from './trial';
import { TrialRunner, type NodeEnd, type TrialNode } from './TrialRunner';

const TRUTH = '/diff_drives/rover/ground_truth';
const GAP = '/world/rover/clearance';
const INPUT = '/diff_drives/rover/cmd_vel';
const FACTS = { threshold: 20, maxAcceleration: 0.5, sensors: [] };
const pose = (x: number) => ({ pose: { pose: { position: { x, y: 0, z: 0 }, orientation: { x: 0, y: 0, z: 0, w: 1 } } } });

function setup(count = 3, read = async (): Promise<Condition[]> => [['停止距離', '20 cm']], silence = 0, drivers: () => string[] = () => ['/safety_controller'], node?: TrialNode) {
  const client = new FakeRosClient();
  const starts = vi.fn(() => ({ success: true, message: 'started' }));
  client.services.set('/world/start_run', starts as () => { success: boolean; message: string });
  const seen: Trial[] = [];
  const onRunStart = vi.fn();
  const runner = new TrialRunner(client, {
    id: 4,
    settings: { base: 'rover', count, minGap: 0, timeLimit: 20, goal: 'stop' },
    readConditions: async () => ({ conditions: await read(), facts: FACTS, silence, input: INPUT, drivers: drivers() }),
    node,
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

  it('does not take a gap or a place that is no number for a hit', async () => {
    const { client, runner, drive, last } = setup(1);
    const ended = runner.run();
    const noise = setInterval(() => {
      client.emit(GAP, { data: null });
      client.emit(TRUTH, { pose: { pose: { position: { x: null, y: 0 }, orientation: { z: 0, w: 1 } } } });
    }, 100);

    await drive(0.9);
    await ended;
    clearInterval(noise);

    expect(last().runs.map((r) => r.verdict)).toEqual(['pass']);
  });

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

  it('reads what was set before the first run', async () => {
    const { runner, last, drive } = setup();
    void runner.run();
    await drive(0.9);
    expect(last()).toMatchObject({ conditions: [['停止距離', '20 cm']], facts: FACTS });
    runner.stop('もういい');
  });

  it('ends at once when stopped while what was set is being read, whatever becomes of the read', async () => {
    const read = vi.fn(() => new Promise<Condition[]>(() => {}));
    const { runner, last, starts } = setup(3, read);
    const ended = runner.run();
    await vi.advanceTimersByTimeAsync(400);
    expect(read).toHaveBeenCalledTimes(1);

    runner.stop('切れた');

    await ended;
    expect(starts).not.toHaveBeenCalled();
    expect(last()).toMatchObject({ state: 'stopped', reason: '切れた' });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not wait for ever for what was set, as when the connection is gone', async () => {
    const { runner, last, starts } = setup(3, () => new Promise(() => {}));
    const ended = runner.run();
    await vi.advanceTimersByTimeAsync(3400);
    await ended;

    expect(starts).not.toHaveBeenCalled();
    expect(last()).toMatchObject({ state: 'stopped', runs: [], reason: 'いまの設定を読めません: 応答がありません' });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not wait for ever for a run to start either', async () => {
    const { client, runner, last } = setup();
    client.services.set('/world/start_run', () => new Promise(() => {}));
    const ended = runner.run();
    await vi.advanceTimersByTimeAsync(3400);
    await ended;

    expect(last()).toMatchObject({ state: 'stopped', runs: [], reason: '走行を始められません: 応答がありません' });
    expect(vi.getTimerCount()).toBe(0);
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
    const { runner, starts, last } = setup(3, undefined, 0, () => ['/a', '/b']);

    const ended = runner.run();
    await vi.advanceTimersByTimeAsync(400);
    await ended;

    expect(last()).toMatchObject({ state: 'stopped', runs: [], reason: expect.stringContaining('rover への指令が混ざります（/a・/b）') });
    expect(starts).not.toHaveBeenCalled();
  });

  it('stops when another node begins to send on the way, and leaves that run out', async () => {
    let drivers = ['/a'];
    const { runner, drive, last } = setup(3, undefined, 0, () => drivers);
    const ended = runner.run();
    await drive(0.9);
    drivers = ['/a', '/b'];
    await drive(0.9);
    await ended;

    expect(last().state).toBe('stopped');
    expect(last().reason).toContain('指令が混ざります');
    expect(last().reason).toContain('数えていません');
    expect(last().runs).toHaveLength(1);
  });

  it('counts a run in which the node that drives the base went away as failed, and then stops', async () => {
    let drivers = ['/a'];
    const { runner, drive, last, starts } = setup(3, undefined, 0, () => drivers);
    const ended = runner.run();
    await drive(0.9);
    drivers = [];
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

describe('TrialRunner with a node that it starts for each run', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  /** A node that runs until it is stopped or the test ends it, and the order of what was done. */
  function withNode(count: number, others: () => string[] = () => []) {
    const done: string[] = [];
    let finish: ((end: NodeEnd) => void) | null = null;
    const node: TrialNode = {
      name: 'my_stopper',
      label: 'my_stopper（コード 3fa9c1）',
      start: vi.fn(() => {
        done.push('start');
        return new Promise<NodeEnd>((resolve) => (finish = resolve));
      }),
      stop: vi.fn(async () => {
        if (finish === null) return false;
        done.push('stop');
        end({ outcome: { ok: true, exitCode: null }, lastLine: '' });
        return true;
      }),
    };
    const end = (how: NodeEnd) => {
      const resolve = finish;
      finish = null;
      resolve?.(how);
    };
    const test = setup(count, undefined, 0, () => [...others(), ...(finish === null ? [] : ['/stopper_of_mine'])], node);
    test.starts.mockImplementation(() => {
      done.push('start_run');
      return { success: true, message: 'started' };
    });
    /** Breaks down, as a node does that raises an error. */
    const crash = () => end({ outcome: { ok: true, exitCode: 1 }, lastLine: 'ValueError: boom' });
    return { ...test, node, done, crash, end, isRunning: () => finish !== null };
  }

  it('starts it only after the base is back at the start, anew for each run, and leaves it stopped', async () => {
    const { runner, drive, last, done, isRunning } = withNode(2);
    const ended = runner.run();
    await drive(0.9);
    await drive(0.9);
    await ended;

    expect(last()).toMatchObject({ state: 'done', reason: null });
    expect(last().runs.map((run) => run.verdict)).toEqual(['pass', 'pass']);
    expect(done).toEqual(['start_run', 'start', 'stop', 'start_run', 'start', 'stop']);
    expect(isRunning()).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('names it among the conditions, whatever the node calls itself', async () => {
    const { runner, drive, last } = withNode(1);
    const ended = runner.run();
    await drive(0.9);
    await ended;

    expect(last().conditions).toEqual([['制御', 'my_stopper（コード 3fa9c1）'], ['停止距離', '20 cm']]);
  });

  it('stops one that already runs, and waits until the graph has forgotten it', async () => {
    const seen = ['/stopper_of_mine'];
    const { runner, node, last, starts, drive } = withNode(1, () => seen);
    void node.start();
    const ended = runner.run();
    await vi.advanceTimersByTimeAsync(1000);
    expect(node.stop).toHaveBeenCalled();
    expect(last()).toMatchObject({ state: 'running' });
    expect(starts).not.toHaveBeenCalled();

    seen.pop();
    await drive(0.9);
    await drive(0.9);
    await ended;
    expect(last()).toMatchObject({ state: 'done' });
  });

  it('does not start while another node drives the base, and says which', async () => {
    const { runner, last, starts, node } = withNode(1, () => ['/safety_controller']);

    const ended = runner.run();
    await vi.advanceTimersByTimeAsync(400);
    await ended;

    expect(last().state).toBe('stopped');
    expect(last().reason).toContain('rover への指令が混ざります（my_stopper・安全制御）');
    expect(starts).not.toHaveBeenCalled();
    expect(node.start).not.toHaveBeenCalled();
  });

  it('stops when another node begins to send on the way, and leaves that run out', async () => {
    const others: string[] = [];
    const { runner, drive, last, isRunning } = withNode(3, () => others);
    const ended = runner.run();
    await drive(0.9);
    others.push('/safety_controller');
    await drive(0.9);
    await ended;

    expect(last().reason).toContain('指令が混ざります');
    expect(last().reason).toContain('数えていません');
    expect(last().runs).toHaveLength(1);
    expect(isRunning()).toBe(false);
  });

  it('fails a run in which it broke down, says how, and goes on with the next', async () => {
    const { runner, client, drive, last, crash } = withNode(2);
    const ended = runner.run();
    await vi.advanceTimersByTimeAsync(400);
    for (let x = 0; x < 0.4; x += 0.05) {
      client.emit(INPUT, {});
      client.emit(GAP, { data: 1.07 - x });
      client.emit(TRUTH, pose(x));
      await vi.advanceTimersByTimeAsync(100);
    }
    crash();
    for (let t = 0; t < 22; t++) {
      client.emit(GAP, { data: 0.7 });
      client.emit(TRUTH, pose(0.35));
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(last().runs).toMatchObject([{ verdict: 'cut', note: '終了コード 1: ValueError: boom' }]);

    await drive(0.9);
    await ended;

    expect(last()).toMatchObject({ state: 'done', runs: [{ verdict: 'cut' }, { verdict: 'pass' }] });
    expect(last().runs[1].note).toBeUndefined();
  });

  it('stops the trial when it ends before the base has set off, as it would each time', async () => {
    const { runner, last, crash } = withNode(20);
    const ended = runner.run();
    await vi.advanceTimersByTimeAsync(600);

    crash();
    await ended;

    expect(last()).toMatchObject({ state: 'stopped', runs: [] });
    expect(last().reason).toBe('my_stopper が、車体が走り出す前に終わりました（終了コード 1: ValueError: boom）');
  });

  it('stops the trial when it cannot be started', async () => {
    const { runner, last, end } = withNode(20);
    const ended = runner.run();
    await vi.advanceTimersByTimeAsync(400);

    end({ outcome: { ok: false, error: 'The code is too long.' }, lastLine: '' });
    await ended;

    expect(last().reason).toContain('The code is too long.');
  });

  it('is stopped with the trial, and the trial is over only then', async () => {
    const { runner, drive, node, isRunning } = withNode(3);
    const ended = runner.run();
    await drive(0.9);
    expect(isRunning()).toBe(true);

    runner.stop('中止しました');
    await ended;

    expect(node.stop).toHaveBeenCalled();
    expect(isRunning()).toBe(false);
  });

  it('waits for its first command before the time counts', async () => {
    const { runner, client, drive, last } = withNode(1);
    const ended = runner.run();
    for (let t = 0; t < 70; t++) {
      client.emit(GAP, { data: 1.07 });
      client.emit(TRUTH, pose(0));
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(last().state).toBe('running');
    await drive(0.9);
    await ended;

    expect(last().runs[0].seconds).toBeLessThan(3);
  });
});
