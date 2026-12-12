/**
 * `make dev` only: lets the dev server tell the app that it is about to be restarted.
 *
 * vite-plugin-electron restarts the app by sending it SIGTERM, which Electron turns into an ordinary
 * quit. Quitting stops the ROS 2 stack, so the app has to know beforehand that this is a restart.
 * The two sides talk over the IPC channel the plugin opens when it starts Electron.
 */
export const DEV_RESTART_MESSAGE = 'kairos:dev-restart';
export const DEV_RESTART_READY_MESSAGE = 'kairos:dev-restart-ready';

/** Long enough to interrupt commands in the container, short enough that a stuck app is still replaced. */
const READY_TIMEOUT_MS = 5_000;

/** The part of the Electron child process that the dev server needs. */
export interface DevApp {
  connected: boolean;
  send(message: string, callback: (error: Error | null) => void): boolean;
  on(event: string, listener: (message?: unknown) => void): unknown;
  off(event: string, listener: (message?: unknown) => void): unknown;
}

/** The part of the app's own `process` that listening needs. `send` exists only with an IPC channel. */
export interface DevServerPort {
  on(event: 'message', listener: (message: unknown) => void): unknown;
  send?: (message: string) => unknown;
}

/** Dev server side: resolves when the app is ready to be replaced, or cannot answer. Never rejects. */
export function announceDevRestart(app: DevApp | undefined, timeoutMs = READY_TIMEOUT_MS): Promise<void> {
  if (!app?.connected) return Promise.resolve();
  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      app.off('message', onMessage);
      app.off('exit', finish);
      app.off('disconnect', finish);
      resolve();
    };
    const onMessage = (message: unknown) => {
      if (message === DEV_RESTART_READY_MESSAGE) finish();
    };
    const timer = setTimeout(finish, timeoutMs);
    app.on('message', onMessage);
    app.on('exit', finish);
    app.on('disconnect', finish);
    app.send(DEV_RESTART_MESSAGE, (error) => {
      if (error) finish();
    });
  });
}

/**
 * Dev server side: returns a function that announces the restart and then runs the plugin's `startup`.
 * Restarts run one after another, so each one is announced to the app that it replaces.
 */
export function createDevRestarter(
  currentApp: () => DevApp | undefined,
): (startup: () => Promise<void>) => Promise<void> {
  let previous: Promise<unknown> = Promise.resolve();
  return (startup) => {
    const restart = previous
      .then(() => announceDevRestart(currentApp()))
      .then(startup);
    previous = restart.catch(() => undefined);
    return restart;
  };
}

/** App side: runs `prepare` when the dev server announces a restart, then lets it go ahead. */
export function listenForDevRestart(port: DevServerPort, prepare: () => Promise<void>): void {
  port.on('message', (message) => {
    if (message !== DEV_RESTART_MESSAGE) return;
    void prepare()
      .catch(() => undefined)
      .then(() => port.send?.(DEV_RESTART_READY_MESSAGE));
  });
}
