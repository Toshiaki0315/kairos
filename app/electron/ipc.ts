import type { ContainerState } from './container/types';

export const IpcChannels = {
  containerGetState: 'container:get-state',
  containerStart: 'container:start',
  containerStop: 'container:stop',
  containerStateChanged: 'container:state-changed',
  consoleRun: 'console:run',
  consoleStop: 'console:stop',
  consoleOutput: 'console:output',
  consoleEnded: 'console:ended',
  nodeRun: 'node:run',
  nodeStop: 'node:stop',
  nodeOutput: 'node:output',
  nodeEnded: 'node:ended',
  nodeSave: 'node:save',
  nodeOpen: 'node:open',
  launchReadFile: 'launch:read-file',
  launchLifecycle: 'launch:lifecycle',
  launchFollow: 'launch:follow',
  launchUnfollow: 'launch:unfollow',
  launchOutput: 'launch:output',
  setupSave: 'setup:save',
  setupOpen: 'setup:open',
  setupOpenRecent: 'setup:open-recent',
  setupOpenDropped: 'setup:open-dropped',
  setupMenu: 'setup:menu',
  trialSave: 'trial:save',
  bagList: 'bag:list',
  bagRecord: 'bag:record',
  bagStarted: 'bag:started',
  bagPlay: 'bag:play',
  bagStop: 'bag:stop',
  bagRemove: 'bag:remove',
} as const;

/** Result of an invoke call; errors are serialized as messages so the renderer can display them. */
export type IpcResult = { ok: true } | { ok: false; error: string };

/**
 * How a console command ended: its exit code (null when a signal ended it), or why it could not run.
 * A node's end also says the last line the node printed: the output goes to the window by another
 * way than this answer, and its last lines may not be there yet when the answer is.
 */
export type ConsoleOutcome = { ok: true; exitCode: number | null; lastLine?: string } | { ok: false; error: string };

/** Runs command lines in the ROS 2 container, one at a time. */
export interface ConsoleApi {
  /** Resolves when the command has ended; its output arrives through onOutput in the meantime. */
  run(commandLine: string): Promise<ConsoleOutcome>;
  /** Interrupts the running command like Ctrl+C; a second call kills it. */
  stop(): Promise<void>;
  onOutput(listener: (chunk: string) => void): () => void;
}

/** Runs Python nodes written in the app inside the ROS 2 container; several at once, told apart by name. */
export interface NodeRunnerApi {
  /** Resolves when the node has ended; what it prints arrives through onOutput in the meantime. */
  run(name: string, code: string): Promise<ConsoleOutcome>;
  /** Interrupts the named node like Ctrl+C; a second call kills it. */
  stop(name: string): Promise<void>;
  /** `name` says which node printed the chunk. */
  onOutput(listener: (name: string, chunk: string) => void): () => void;
}

/** Keeps the code of nodes as Python files. */
export interface NodeFileApi {
  /** Asks where, offering `<name>.py`, then writes `code` there. */
  save(name: string, code: string): Promise<FileSaveResult>;
  /** Asks for a Python file, then reads it. */
  open(): Promise<FileOpenResult>;
}

/** How many of the last log lines LaunchApi.follow() starts from; the launch tab keeps no more than this. */
export const LAUNCH_TAIL_LINES = 1000;

/** The launch file the ROS 2 container runs, with the command that runs it. */
export type LaunchFileResult = { ok: true; command: string; path: string; text: string } | { ok: false; error: string };

/** Log lines, or why they could not be read. */
export type LaunchLinesResult = { ok: true; lines: string[] } | { ok: false; error: string };

/** What `ros2 launch` in the ROS 2 container runs and says. */
export interface LaunchApi {
  readFile(): Promise<LaunchFileResult>;
  /** launch's own lines from the whole log: when each process started and ended. */
  lifecycle(): Promise<LaunchLinesResult>;
  /** Starts (or starts over) sending the last lines of the log, then every new line, through onOutput. */
  follow(): Promise<IpcResult>;
  unfollow(): Promise<void>;
  onOutput(listener: (chunk: string) => void): () => void;
}

/** Where a file was saved, or that the user canceled, or why it failed. */
export type FileSaveResult = { ok: true; path: string } | { ok: false; canceled: true } | { ok: false; error: string };
export type SetupSaveResult = FileSaveResult;

/** The text of the file the user opened, or that they canceled, or why it failed. */
export type FileOpenResult =
  | { ok: true; path: string; text: string }
  | { ok: false; canceled: true }
  | { ok: false; error: string };

export type SetupOpenResult = FileOpenResult;

/** What the file menu asks the window to do with setups. */
export type SetupMenuCommand =
  | { type: 'open' }
  | { type: 'save' }
  | { type: 'sample'; id: string }
  | { type: 'recent'; path: string };

/** Saves the results of a trial where the user picks. */
export interface TrialFileApi {
  /** Asks where, then writes `csv` there. */
  save(csv: string): Promise<FileSaveResult>;
}

/** What goes before the name of each topic when a recording is replayed. */
export const REPLAY_PREFIX = '/replay';

/** A recording of the driving world (`ros2 bag`), kept in the ROS 2 container's volume. */
export interface Recording {
  /** "run-" and when it was started: run-20261213-090503. */
  id: string;
  /** How long it is; null for one that was cut off before it was closed. */
  seconds: number | null;
  bytes: number;
  /** The topics with at least one message. */
  topics: string[];
  /** What the window gave when the recording was started. */
  note: string;
}

export type RecordingsResult = { ok: true; recordings: Recording[] } | { ok: false; error: string };

/** Records what the topics carry, and replays it under REPLAY_PREFIX; one of the two at a time. */
export interface BagApi {
  /** The newest first. */
  list(): Promise<RecordingsResult>;
  /** Resolves when the recording has ended. */
  record(note: string): Promise<IpcResult>;
  /** Calls `listener` when a recording really began, some time after it was asked for. */
  onStarted(listener: () => void): () => void;
  /** Resolves when the replay has ended. */
  play(id: string): Promise<IpcResult>;
  /** Ends either of them, and resolves when it did. */
  stop(): Promise<void>;
  remove(id: string): Promise<IpcResult>;
}

/** Saves and opens setup files (the devices running and their parameters) where the user picks. */
export interface SetupFileApi {
  /** Asks where to save, then writes `text` there. */
  save(text: string): Promise<SetupSaveResult>;
  /** Asks for a file, then reads it. */
  open(): Promise<SetupOpenResult>;
  /** Reads a file the file menu lists as used recently; no other file. */
  openRecent(path: string): Promise<SetupOpenResult>;
  /** Calls `listener` with each command the file menu gives; returns how to stop. */
  onMenu(listener: (command: SetupMenuCommand) => void): () => void;
  /** Calls `listener` with each file dropped on the window, as read; returns how to stop. */
  onDropped(listener: (opened: SetupOpenResult) => void): () => void;
}

/** API exposed to the renderer as window.kairos via contextBridge. */
export interface KairosApi {
  container: {
    getState(): Promise<ContainerState>;
    start(): Promise<IpcResult>;
    stop(): Promise<IpcResult>;
    onStateChange(listener: (state: ContainerState) => void): () => void;
  };
  console: ConsoleApi;
  nodes: NodeRunnerApi;
  nodeFiles: NodeFileApi;
  launch: LaunchApi;
  setup: SetupFileApi;
  trial: TrialFileApi;
  bags: BagApi;
}
