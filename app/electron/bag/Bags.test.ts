import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CommandRunner } from '../container/types';
import { Bags, MAX_RECORDING_S, STOP_GRACE_MS } from './Bags';

// @vitest-environment node

const COMPOSE_PATH = '/fake/app/docker/docker-compose.yml';
const ENV = { PATH: '/opt/homebrew/bin', DOCKER_HOST: 'unix:///fake/docker.sock' };
const EXEC = ['compose', '-f', COMPOSE_PATH, 'exec', '-T', 'ros2'];
const ID = 'run-20261213-090503';

function setup(stdout = '[]') {
  let end: ((exitCode: number | null) => void) | null = null;
  let emit: (chunk: string) => void = () => undefined;
  const console = {
    run: vi.fn((_line: string, onOutput: (chunk: string) => void) => {
      emit = onOutput;
      return new Promise<{ exitCode: number | null }>((resolve) => {
        end = (exitCode) => resolve({ exitCode });
      });
    }),
    stop: vi.fn(async () => undefined),
    isRunning: () => end !== null,
  };
  const runner = { run: vi.fn(async (..._args: Parameters<CommandRunner['run']>) => ({ stdout, stderr: '' })) };
  const bags = new Bags({
    console,
    runner,
    composePath: COMPOSE_PATH,
    env: async () => ENV,
    now: () => new Date(2026, 11, 13, 9, 5, 3),
  });
  return {
    bags,
    console,
    runner,
    end: (exitCode: number | null) => {
      end?.(exitCode);
      end = null;
    },
    emit: (chunk: string) => emit(chunk),
    line: () => console.run.mock.calls.at(-1)![0],
  };
}

const bag = (changes = {}) => ({ id: ID, seconds: 6.3, bytes: 34_000, topics: ['/diff_drives/rover/odom'], note: 'a%20b', ...changes });

describe('Bags', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('records every topic but the replayed ones, under the time it was started, for a limited time', async () => {
    const { bags, line, end } = setup();
    const recording = bags.record('停止距離 = "60"\'', () => undefined);

    expect(line()).toContain(`exec timeout -s INT ${MAX_RECORDING_S} ros2 bag record --all-topics`);
    expect(line()).toContain(`-o /bags/${ID}`);
    expect(line()).toContain("--exclude-regex '^/replay/'");
    end(124);
    await expect(recording).resolves.toBeUndefined();
  });

  it('still lists the recording that is being replayed', async () => {
    const { bags, console, end } = setup(JSON.stringify([bag()]));
    const playing = bags.play(ID);
    await vi.advanceTimersByTimeAsync(0);
    expect(console.run).toHaveBeenCalled();

    expect((await bags.list()).map((one) => one.id)).toEqual([ID]);

    end(0);
    await playing;
  });

  it('keeps every character of the note out of the hands of the shell and of the KEY=VALUE form', () => {
    const { bags, line } = setup();
    void bags.record("a=b'; rm -rf / #停", () => undefined);

    const note = /--custom-data 'note=([^']*)'/.exec(line())![1];
    expect(note).toMatch(/^[A-Za-z0-9%._~!*()-]+$/);
    expect(decodeURIComponent(note)).toBe("a=b'; rm -rf / #停");
  });

  it('refuses a note too long for a command', async () => {
    const { bags, console } = setup();
    await expect(bags.record('x'.repeat(20_000), () => undefined)).rejects.toThrow(/too long/);
    expect(console.run).not.toHaveBeenCalled();
  });

  it('says once that it records, when it listens to where a base really is', () => {
    const { bags, emit } = setup();
    const onStarted = vi.fn();
    void bags.record('', onStarted);

    emit("[INFO]: Subscribed to topic '/client_count'\n[INFO]: Subscribed to topic '/diff_dri");
    expect(onStarted).not.toHaveBeenCalled();
    emit("ves/rover/ground_truth'\n");
    emit("[INFO]: Subscribed to topic '/diff_drives/other/ground_truth'\n");
    expect(onStarted).toHaveBeenCalledTimes(1);
  });

  it('says why it could not record', async () => {
    const { bags, emit, end } = setup();
    const recording = bags.record('', () => undefined);
    emit('usage: ros2 bag\nNo space left on device\n');
    end(1);
    await expect(recording).rejects.toThrow('No space left on device');
  });

  it('replays every topic under /replay, once the window is heard to listen', async () => {
    const { bags, line, end } = setup(JSON.stringify([bag({ topics: ['/diff_drives/rover/odom', '/world/rover/clearance'] })]));
    const playing = bags.play(ID);
    await vi.advanceTimersByTimeAsync(0);

    expect(line()).toBe(
      `exec ros2 bag play /bags/${ID} --disable-keyboard-controls --start-paused --clock 10 ` +
        '--topics /diff_drives/rover/odom /world/rover/clearance --remap /clock:=/replay/clock ' +
        '/diff_drives/rover/odom:=/replay/diff_drives/rover/odom /world/rover/clearance:=/replay/world/rover/clearance',
    );
    end(0);
    await expect(playing).resolves.toBeUndefined();
  });

  it('replays only a recording there is, with topics that are names', async () => {
    const { bags, console } = setup(JSON.stringify([bag({ topics: ['/a; rm -rf /'] })]));
    await expect(bags.play('run-20261213-090504')).rejects.toThrow(/no such recording/i);
    await expect(bags.play(ID)).rejects.toThrow(/nothing to replay/i);
    expect(console.run).not.toHaveBeenCalled();
  });

  it('does one thing at a time', async () => {
    const { bags } = setup(JSON.stringify([bag()]));
    void bags.record('', () => undefined);
    await expect(bags.play(ID)).rejects.toThrow(/already/);
    await expect(bags.record('', () => undefined)).rejects.toThrow(/already/);
  });

  it('interrupts what runs and waits until the recording was closed, as killing it would spoil it', async () => {
    const { bags, console, end } = setup();
    const recording = bags.record('', () => undefined);
    let stopped = false;
    const stopping = bags.stop().then(() => (stopped = true));
    await vi.advanceTimersByTimeAsync(STOP_GRACE_MS - 1);
    expect(console.stop).toHaveBeenCalledTimes(1);
    expect(stopped).toBe(false);

    end(2);
    await stopping;
    // Interrupted, it ends with an error code; that is how it was asked to end.
    await expect(recording).resolves.toBeUndefined();
    await vi.advanceTimersByTimeAsync(STOP_GRACE_MS);
    expect(console.stop).toHaveBeenCalledTimes(1);
  });

  it('does not kill the recording when it is asked to stop again while the file is being closed', async () => {
    const { bags, console, end } = setup();
    void bags.record('', () => undefined);
    // The button, then the window being reloaded or the app being quit.
    const both = Promise.all([bags.stop(), bags.stop()]);
    await vi.advanceTimersByTimeAsync(STOP_GRACE_MS / 2);
    const third = bags.stop();
    expect(console.stop).toHaveBeenCalledTimes(1);

    end(2);
    await Promise.all([both, third]);
    void bags.record('', () => undefined);
    void bags.stop();
    expect(console.stop).toHaveBeenCalledTimes(2);
  });

  it('kills what does not end when interrupted', async () => {
    const { bags, console, end } = setup();
    void bags.record('', () => undefined);
    console.stop.mockImplementation(async () => {
      if (console.stop.mock.calls.length === 2) end(null);
      return undefined;
    });
    const stopping = bags.stop();
    await vi.advanceTimersByTimeAsync(STOP_GRACE_MS);
    await stopping;
    expect(console.stop).toHaveBeenCalledTimes(2);
  });

  it('has nothing to stop when nothing runs', async () => {
    const { bags, console } = setup();
    await bags.stop();
    expect(console.stop).not.toHaveBeenCalled();
  });

  it('lists the recordings with their notes as they were given, but not the one being made', async () => {
    const cut = bag({ id: 'run-20261213-080000', seconds: null, topics: [], note: '' });
    const { bags, runner, end } = setup(JSON.stringify([bag(), cut]));

    await expect(bags.list()).resolves.toEqual([bag({ note: 'a b' }), cut]);
    expect(runner.run).toHaveBeenCalledWith('docker', [...EXEC, 'python3', '-c', expect.any(String)], ENV, expect.anything());

    void bags.record('', () => undefined);
    await expect(bags.list()).resolves.toEqual([cut]);
    end(0);
  });

  it('waits for the one being closed before it lists them, so that it is among them', async () => {
    const { bags, runner, end } = setup(JSON.stringify([bag()]));
    void bags.record('', () => undefined);
    void bags.stop();
    const listing = bags.list();
    await vi.advanceTimersByTimeAsync(0);
    expect(runner.run).not.toHaveBeenCalled();
    end(2);
    await expect(listing).resolves.toHaveLength(1);
  });

  it('takes a note that cannot be decoded for none', async () => {
    const { bags } = setup(JSON.stringify([bag({ note: '%E5%81' })]));
    await expect(bags.list()).resolves.toMatchObject([{ note: '' }]);
  });

  it('removes a recording by its name, and nothing else', async () => {
    const { bags, runner } = setup();
    await bags.remove(ID);
    expect(runner.run).toHaveBeenCalledWith('docker', [...EXEC, 'rm', '-rf', '--', `/bags/${ID}`], ENV, expect.anything());

    for (const id of ['', '..', '../etc', `${ID}/..`, `${ID}\n`]) await expect(bags.remove(id)).rejects.toThrow(/no such recording/i);
    expect(runner.run).toHaveBeenCalledTimes(1);
  });

  it('does not remove the one being made', async () => {
    const { bags, runner } = setup();
    void bags.record('', () => undefined);
    await expect(bags.remove(ID)).rejects.toThrow(/going on/);
    expect(runner.run).not.toHaveBeenCalled();
  });
});
