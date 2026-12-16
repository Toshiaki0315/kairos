import type { Bags } from './bag/Bags';
import type { ContainerConsole } from './console/ContainerConsole';
import type { ContainerManager } from './container/ContainerManager';
import { errorMessage } from './errorMessage';
import { IpcChannels, type ConsoleOutcome, type IpcResult, type LaunchFileResult, type LaunchLinesResult, type RecordingsResult } from './ipc';
import { LAUNCH_COMMAND, LAUNCH_FILE, type LaunchLog } from './launch/LaunchLog';
import type { NodeFiles } from './nodes/NodeFiles';
import type { PythonNodeManager } from './nodes/PythonNodeManager';
import type { SetupFiles } from './setup/SetupFiles';
import type { TrialFiles } from './trial/TrialFiles';

/** The part of Electron's IpcMainInvokeEvent the handlers use: where to send output while a call runs. */
export interface IpcEvent {
  sender: { isDestroyed(): boolean; send(channel: string, ...args: unknown[]): void };
}

export type IpcListener = (event: IpcEvent, ...args: unknown[]) => unknown;

/** What the handlers call; the main process gives the real ones, a test gives stand-ins. */
export interface IpcBackend {
  containerManager: Pick<ContainerManager, 'getState' | 'start' | 'stop'>;
  containerConsole: Pick<ContainerConsole, 'run' | 'stop'>;
  pythonNodes: Pick<PythonNodeManager, 'run' | 'stop'>;
  launchLog: Pick<LaunchLog, 'readFile' | 'lifecycle' | 'follow' | 'unfollow'>;
  setupFiles: Pick<SetupFiles, 'save' | 'open' | 'openDropped' | 'openRecent'>;
  nodeFiles: Pick<NodeFiles, 'save' | 'open'>;
  trialFiles: Pick<TrialFiles, 'save'>;
  bags: Pick<Bags, 'list' | 'record' | 'play' | 'remove'>;
  /** Closes a recording or a replay; never rejects. */
  endBag: () => Promise<unknown>;
}

type Failure = { ok: false; error: string };

/** How much of the end of a node's output is kept to find its last line in. */
const TAIL_CHARS = 4096;

/**
 * The argument, when it is a string. Anything else is refused instead of being turned into one:
 * String() would make "[object Object]" of it, or run the value's own toString().
 */
function text(value: unknown, name: string): string {
  if (typeof value !== 'string') throw new Error(`${name} must be a string`);
  return value;
}

/** What `task` gives; a refused argument or a failure becomes the message the window shows. */
async function answer<T>(task: () => T | Promise<T>): Promise<T | Failure> {
  try {
    return await task();
  } catch (error) {
    return { ok: false, error: errorMessage(error) };
  }
}

const done = async (task: Promise<void>): Promise<IpcResult> => {
  await task;
  return { ok: true };
};

/**
 * Registers what answers each call of window.kairos. `handle` is the main process's own: it
 * refuses a call that is not from the app's page before the listener sees it.
 */
export function registerIpcHandlers(handle: (channel: string, listener: IpcListener) => void, backend: IpcBackend): void {
  const { containerManager, containerConsole, pythonNodes, launchLog, setupFiles, nodeFiles, trialFiles, bags, endBag } = backend;
  /** Sends to the window that asked, unless it is gone by now. */
  const send = (event: IpcEvent, channel: string, ...args: unknown[]) => {
    if (!event.sender.isDestroyed()) event.sender.send(channel, ...args);
  };

  /**
   * What `task` gives, after a mark on `channel` that the output it sent is at its end. The mark
   * goes the way the output does, so the window, which is told the answer another way, can wait
   * until the output is all there (see endOfOutput.ts). `token` is the window's, to know its mark by.
   */
  const thenMarkEnd = async <T>(event: IpcEvent, channel: string, token: unknown, task: () => Promise<T>): Promise<T> => {
    try {
      return await task();
    } finally {
      if (typeof token === 'string') send(event, channel, token);
    }
  };

  handle(IpcChannels.containerGetState, () => containerManager.getState());
  handle(IpcChannels.containerStart, () => answer(() => done(containerManager.start())));
  handle(IpcChannels.containerStop, () =>
    answer(async (): Promise<IpcResult> => {
      await endBag();
      await containerManager.stop();
      return { ok: true };
    }),
  );
  handle(IpcChannels.consoleRun, (event, commandLine: unknown, token: unknown) =>
    thenMarkEnd(event, IpcChannels.consoleEnded, token, () =>
      answer(async (): Promise<ConsoleOutcome> => {
        const { exitCode } = await containerConsole.run(text(commandLine, 'commandLine'), (chunk) =>
          send(event, IpcChannels.consoleOutput, chunk),
        );
        return { ok: true, exitCode };
      }),
    ),
  );
  handle(IpcChannels.consoleStop, () => containerConsole.stop());
  handle(IpcChannels.nodeRun, (event, name: unknown, code: unknown, token: unknown) =>
    thenMarkEnd(event, IpcChannels.nodeEnded, token, () =>
      answer(async (): Promise<ConsoleOutcome> => {
        const nodeName = text(name, 'name');
        let tail = '';
        const { exitCode } = await pythonNodes.run(nodeName, text(code, 'code'), (chunk) => {
          tail = (tail + chunk).slice(-TAIL_CHARS);
          send(event, IpcChannels.nodeOutput, nodeName, chunk);
        });
        return { ok: true, exitCode, lastLine: tail.trimEnd().split('\n').at(-1) ?? '' };
      }),
    ),
  );
  // Stopping answers with nothing, so a refused name rejects the call.
  handle(IpcChannels.nodeStop, (_event, name: unknown) => pythonNodes.stop(text(name, 'name')));
  handle(IpcChannels.launchReadFile, () =>
    answer(
      async (): Promise<LaunchFileResult> => ({
        ok: true,
        command: LAUNCH_COMMAND,
        path: LAUNCH_FILE,
        text: await launchLog.readFile(),
      }),
    ),
  );
  handle(IpcChannels.launchLifecycle, () =>
    answer(async (): Promise<LaunchLinesResult> => ({ ok: true, lines: await launchLog.lifecycle() })),
  );
  handle(IpcChannels.launchFollow, (event) =>
    answer(() => done(launchLog.follow((chunk) => send(event, IpcChannels.launchOutput, chunk)))),
  );
  handle(IpcChannels.launchUnfollow, () => launchLog.unfollow());
  handle(IpcChannels.setupSave, (_event, setup: unknown) => answer(() => setupFiles.save(text(setup, 'text'))));
  handle(IpcChannels.setupOpen, () => setupFiles.open());
  handle(IpcChannels.setupOpenDropped, (_event, file: unknown) => answer(() => setupFiles.openDropped(text(file, 'path'))));
  handle(IpcChannels.setupOpenRecent, (_event, file: unknown) => answer(() => setupFiles.openRecent(text(file, 'path'))));
  handle(IpcChannels.nodeSave, (_event, name: unknown, code: unknown) =>
    answer(() => nodeFiles.save(text(name, 'name'), text(code, 'code'))),
  );
  handle(IpcChannels.nodeOpen, () => nodeFiles.open());
  handle(IpcChannels.trialSave, (_event, csv: unknown) => answer(() => trialFiles.save(text(csv, 'csv'))));
  handle(IpcChannels.bagList, () =>
    answer(async (): Promise<RecordingsResult> => ({ ok: true, recordings: await bags.list() })),
  );
  handle(IpcChannels.bagRecord, (event, note: unknown) =>
    answer(() => done(bags.record(text(note, 'note'), () => send(event, IpcChannels.bagStarted)))),
  );
  handle(IpcChannels.bagPlay, (_event, id: unknown) => answer(() => done(bags.play(text(id, 'id')))));
  handle(IpcChannels.bagStop, () => endBag());
  handle(IpcChannels.bagRemove, (_event, id: unknown) => answer(() => done(bags.remove(text(id, 'id')))));
}
