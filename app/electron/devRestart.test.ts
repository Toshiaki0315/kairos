import { EventEmitter } from 'node:events';
import { describe, it, expect, vi } from 'vitest';
import {
  announceDevRestart,
  createDevRestarter,
  listenForDevRestart,
  DEV_RESTART_MESSAGE,
  DEV_RESTART_READY_MESSAGE,
  type DevApp,
} from './devRestart';

/** Stands in for the Electron child process the dev server started; records what it is sent. */
class FakeApp extends EventEmitter {
  connected = true;
  readonly sent: unknown[] = [];

  send(message: unknown, callback: (error: Error | null) => void): boolean {
    this.sent.push(message);
    callback(null);
    return true;
  }

  listenerTotal(): number {
    return this.eventNames().reduce((total, name) => total + this.listenerCount(name), 0);
  }
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

async function isSettled(promise: Promise<unknown>): Promise<boolean> {
  let settled = false;
  void promise.finally(() => (settled = true));
  await tick();
  return settled;
}

describe('announceDevRestart', () => {
  it('tells the app about the restart and waits until it is ready', async () => {
    const app = new FakeApp();

    const announced = announceDevRestart(app);
    expect(app.sent).toEqual([DEV_RESTART_MESSAGE]);
    app.emit('message', 'something else');
    expect(await isSettled(announced)).toBe(false);

    app.emit('message', DEV_RESTART_READY_MESSAGE);
    await announced;
    expect(app.listenerTotal()).toBe(0);
  });

  it.each(['exit', 'disconnect'])('stops waiting on %s', async (event) => {
    const app = new FakeApp();
    const announced = announceDevRestart(app);

    app.emit(event);

    await expect(announced).resolves.toBeUndefined();
  });

  it('gives up on an app that never answers', async () => {
    vi.useFakeTimers();
    try {
      const announced = announceDevRestart(new FakeApp(), 1000);
      await vi.advanceTimersByTimeAsync(1000);
      await expect(announced).resolves.toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not wait when the message cannot be sent', async () => {
    const app = new FakeApp();
    app.send = (_message, callback) => {
      callback(new Error('channel closed'));
      return false;
    };

    await expect(announceDevRestart(app)).resolves.toBeUndefined();
  });

  it('does nothing before the first start or once the app is disconnected', async () => {
    const app = new FakeApp();
    app.connected = false;

    await announceDevRestart(undefined);
    await announceDevRestart(app);

    expect(app.sent).toEqual([]);
  });
});

describe('createDevRestarter', () => {
  it('starts the app only after the running one is ready to be replaced', async () => {
    const app = new FakeApp();
    const startup = vi.fn(async () => undefined);
    const restart = createDevRestarter(() => app);

    const restarted = restart(startup);
    await tick();
    expect(startup).not.toHaveBeenCalled();

    app.emit('message', DEV_RESTART_READY_MESSAGE);
    await restarted;
    expect(startup).toHaveBeenCalledOnce();
  });

  it('announces a second quick restart to the app the first one started', async () => {
    const apps = [new FakeApp(), new FakeApp()];
    let current: DevApp = apps[0];
    const restart = createDevRestarter(() => current);

    const first = restart(async () => {
      current = apps[1];
    });
    const second = restart(async () => undefined);
    await tick();
    expect(apps[0].sent).toEqual([DEV_RESTART_MESSAGE]);
    expect(apps[1].sent).toEqual([]);

    apps[0].emit('message', DEV_RESTART_READY_MESSAGE);
    await first;
    await tick();
    expect(apps[1].sent).toEqual([DEV_RESTART_MESSAGE]);

    apps[1].emit('message', DEV_RESTART_READY_MESSAGE);
    await second;
  });

  it('still restarts after a start that failed', async () => {
    const restart = createDevRestarter(() => undefined);
    const startup = vi.fn(async () => undefined);

    await expect(
      restart(async () => {
        throw new Error('spawn failed');
      }),
    ).rejects.toThrow('spawn failed');
    await restart(startup);

    expect(startup).toHaveBeenCalledOnce();
  });
});

describe('listenForDevRestart', () => {
  function createPort() {
    const port = new EventEmitter() as EventEmitter & { send: (message: unknown) => void };
    const send = vi.fn();
    port.send = send;
    return { port, send };
  }

  it('answers once the app has prepared for the restart', async () => {
    const { port, send } = createPort();
    let finish = () => {};
    const prepare = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    listenForDevRestart(port, prepare);

    port.emit('message', DEV_RESTART_MESSAGE);
    await tick();
    expect(prepare).toHaveBeenCalledOnce();
    expect(send).not.toHaveBeenCalled();

    finish();
    await tick();
    expect(send).toHaveBeenCalledExactlyOnceWith(DEV_RESTART_READY_MESSAGE);
  });

  it('answers even when preparing fails', async () => {
    const { port, send } = createPort();
    listenForDevRestart(port, async () => {
      throw new Error('docker is gone');
    });

    port.emit('message', DEV_RESTART_MESSAGE);
    await tick();

    expect(send).toHaveBeenCalledExactlyOnceWith(DEV_RESTART_READY_MESSAGE);
  });

  it("ignores the plugin's other messages, such as a hot reload", async () => {
    const { port, send } = createPort();
    const prepare = vi.fn(async () => undefined);
    listenForDevRestart(port, prepare);

    port.emit('message', 'electron-vite&type=hot-reload');
    await tick();

    expect(prepare).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });
});
