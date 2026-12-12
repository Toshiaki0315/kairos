import type { ContainerManager } from './container/ContainerManager';

/** The part of ContainerManager that quitting the app needs. */
export type BackendManager = Pick<ContainerManager, 'didStartColima' | 'otherRunningContainers' | 'stop' | 'stopColima'>;

export interface ShutdownOptions {
  manager: BackendManager;
  /**
   * Asks whether to stop Colima too. Gets the running containers outside the ROS 2 stack,
   * which would stop with it. Only called when this app session started Colima.
   */
  confirmStopColima: (otherContainers: string[]) => Promise<boolean>;
  /** Leave the ROS 2 stack and Colima as they are; see shouldKeepBackend. */
  keepBackend?: boolean;
}

/**
 * Whether quitting leaves the backend running: when the dev server (`make dev`) is only restarting
 * the app, or when KAIROS_KEEP_BACKEND_ON_QUIT=1 asks for it (end-to-end tests share the stack).
 */
export function shouldKeepBackend({ env, devRestarting }: { env: Record<string, string | undefined>; devRestarting: boolean }): boolean {
  return devRestarting || env.KAIROS_KEEP_BACKEND_ON_QUIT === '1';
}

/**
 * Stops the backend when the app quits: always the ROS 2 stack, and Colima only when this
 * app session started it and the user agrees. Never throws, so quitting cannot get stuck.
 */
export async function shutdownBackend({ manager, confirmStopColima, keepBackend = false }: ShutdownOptions): Promise<void> {
  if (keepBackend) return;

  // Ask first: the answer needs the containers that are still running, and the user should not wait for it.
  const stopColima = manager.didStartColima() && (await confirmStopColima(await manager.otherRunningContainers()));

  // A failure here (Docker unreachable, a timeout) must not keep the app from quitting.
  await manager.stop().catch(() => undefined);
  if (stopColima) await manager.stopColima().catch(() => undefined);
}

export interface QuitHandlerOptions {
  /** Deals with the backend; must not reject. */
  shutdown: () => Promise<void>;
  /** Asks Electron to quit again. */
  quit: () => void;
}

/**
 * Handles `before-quit`: holds the first quit back until `shutdown` is done, then quits for real.
 */
export function createQuitHandler({ shutdown, quit }: QuitHandlerOptions): (event: { preventDefault: () => void }) => void {
  let phase: 'pending' | 'running' | 'done' = 'pending';
  return (event) => {
    if (phase === 'done') return;
    event.preventDefault();
    if (phase === 'running') return;
    phase = 'running';
    void shutdown().finally(() => {
      phase = 'done';
      // Not right away: a shutdown with nothing to stop ends while Electron is still emitting
      // before-quit, and a quit asked for in there closes the window but leaves the app running.
      setImmediate(quit);
    });
  };
}

/** Text of the dialog that asks whether to stop Colima along with the app. */
export function describeColimaStop(otherContainers: string[]): { message: string; detail: string } {
  const lines = ['Colima は KaiRos が起動したものです。ROS 2 コンテナは、どちらを選んでも停止します。'];
  if (otherContainers.length > 0) {
    lines.push(`Colima を終了すると、ほかのコンテナも停止します: ${otherContainers.join('、')}`);
  }
  return { message: 'Colima も終了しますか？', detail: lines.join('\n') };
}
