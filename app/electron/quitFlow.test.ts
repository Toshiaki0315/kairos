import { describe, it, expect, vi } from 'vitest';
import { createQuitHandler, describeColimaStop, shouldKeepBackend, shutdownBackend, type BackendManager } from './quitFlow';

/** A manager that records the order of its calls; names in `failing` reject. */
function createManager(options: { startedColima?: boolean; others?: string[]; failing?: string[] } = {}) {
  const { startedColima = false, others = [], failing = [] } = options;
  const calls: string[] = [];
  const step = (name: string) => async () => {
    calls.push(name);
    if (failing.includes(name)) throw new Error(`${name} failed`);
  };
  const manager: BackendManager = {
    didStartColima: () => startedColima,
    otherRunningContainers: async () => others,
    stop: step('stop'),
    stopColima: step('stopColima'),
  };
  return { manager, calls };
}

describe('shutdownBackend', () => {
  it('stops the ROS 2 stack without asking when the app did not start Colima', async () => {
    const { manager, calls } = createManager();
    const confirmStopColima = vi.fn(async () => true);

    await shutdownBackend({ manager, confirmStopColima });

    expect(confirmStopColima).not.toHaveBeenCalled();
    expect(calls).toEqual(['stop']);
  });

  it('asks before stopping a Colima the app started, naming the other running containers', async () => {
    const { manager } = createManager({ startedColima: true, others: ['postgres'] });
    const confirmStopColima = vi.fn(async () => true);

    await shutdownBackend({ manager, confirmStopColima });

    expect(confirmStopColima).toHaveBeenCalledExactlyOnceWith(['postgres']);
  });

  it('stops the ROS 2 stack and then Colima when the user agrees', async () => {
    const { manager, calls } = createManager({ startedColima: true });

    await shutdownBackend({ manager, confirmStopColima: async () => true });

    expect(calls).toEqual(['stop', 'stopColima']);
  });

  it('stops only the ROS 2 stack when the user keeps Colima', async () => {
    const { manager, calls } = createManager({ startedColima: true });

    await shutdownBackend({ manager, confirmStopColima: async () => false });

    expect(calls).toEqual(['stop']);
  });

  it('asks before it stops anything', async () => {
    const { manager, calls } = createManager({ startedColima: true });
    const confirmStopColima = vi.fn(async () => {
      expect(calls).toEqual([]);
      return false;
    });

    await shutdownBackend({ manager, confirmStopColima });

    expect(confirmStopColima).toHaveBeenCalled();
  });

  it('still stops Colima when stopping the ROS 2 stack fails', async () => {
    const { manager, calls } = createManager({ startedColima: true, failing: ['stop'] });

    await expect(shutdownBackend({ manager, confirmStopColima: async () => true })).resolves.toBeUndefined();

    expect(calls).toEqual(['stop', 'stopColima']);
  });

  it('does not throw when stopping Colima fails', async () => {
    const { manager } = createManager({ startedColima: true, failing: ['stopColima'] });

    await expect(shutdownBackend({ manager, confirmStopColima: async () => true })).resolves.toBeUndefined();
  });

  it('leaves everything running when asked to keep the backend', async () => {
    const { manager, calls } = createManager({ startedColima: true });
    const confirmStopColima = vi.fn(async () => true);

    await shutdownBackend({ manager, confirmStopColima, keepBackend: true });

    expect(confirmStopColima).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
  });
});

describe('shouldKeepBackend', () => {
  it('stops the backend when the user quits the app', () => {
    expect(shouldKeepBackend({ env: {}, devRestarting: false })).toBe(false);
  });

  it('keeps the backend when the dev server restarts the app', () => {
    expect(shouldKeepBackend({ env: {}, devRestarting: true })).toBe(true);
  });

  it('keeps the backend when KAIROS_KEEP_BACKEND_ON_QUIT is 1, and only then', () => {
    expect(shouldKeepBackend({ env: { KAIROS_KEEP_BACKEND_ON_QUIT: '1' }, devRestarting: false })).toBe(true);
    expect(shouldKeepBackend({ env: { KAIROS_KEEP_BACKEND_ON_QUIT: '0' }, devRestarting: false })).toBe(false);
  });
});

describe('createQuitHandler', () => {
  const nextTurn = () => new Promise((resolve) => setImmediate(resolve));

  it('holds the quit back until the backend has been dealt with, then quits for real', async () => {
    let finish = () => {};
    const shutdown = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    const quit = vi.fn();
    const onBeforeQuit = createQuitHandler({ shutdown, quit });

    const held = { preventDefault: vi.fn() };
    onBeforeQuit(held);
    onBeforeQuit(held);
    await nextTurn();
    expect(held.preventDefault).toHaveBeenCalledTimes(2);
    expect(shutdown).toHaveBeenCalledOnce();
    expect(quit).not.toHaveBeenCalled();

    finish();
    await nextTurn();
    await nextTurn();
    expect(quit).toHaveBeenCalledOnce();

    const real = { preventDefault: vi.fn() };
    onBeforeQuit(real);
    expect(real.preventDefault).not.toHaveBeenCalled();
    expect(shutdown).toHaveBeenCalledOnce();
  });

  // Electron drops a quit that is asked for while it is still emitting before-quit, microtasks
  // included: the window closes, but the app stays.
  it('does not quit within the held-back quit when there is nothing to wait for', async () => {
    const quit = vi.fn();
    const onBeforeQuit = createQuitHandler({ shutdown: async () => undefined, quit });

    onBeforeQuit({ preventDefault: () => undefined });
    for (let i = 0; i < 20; i++) await Promise.resolve();
    expect(quit).not.toHaveBeenCalled();

    await nextTurn();
    expect(quit).toHaveBeenCalledOnce();
  });
});

describe('describeColimaStop', () => {
  it('asks whether to stop the Colima the app started', () => {
    const { message, detail } = describeColimaStop([]);

    expect(message).toBe('Colima も終了しますか？');
    expect(detail).toContain('KaiRos が起動した');
    expect(detail).not.toContain('コンテナも停止');
  });

  it('warns about the other containers that would stop with Colima', () => {
    const { detail } = describeColimaStop(['postgres', 'redis']);

    expect(detail).toContain('ほかのコンテナも停止します: postgres、redis');
  });
});
