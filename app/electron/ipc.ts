import type { ContainerState } from './container/types';

export const IpcChannels = {
  containerGetState: 'container:get-state',
  containerStart: 'container:start',
  containerStop: 'container:stop',
  containerStateChanged: 'container:state-changed',
  consoleRun: 'console:run',
  consoleStop: 'console:stop',
  consoleOutput: 'console:output',
  nodeRun: 'node:run',
  nodeStop: 'node:stop',
  nodeOutput: 'node:output',
} as const;

/** Result of an invoke call; errors are serialized as messages so the renderer can display them. */
export type IpcResult = { ok: true } | { ok: false; error: string };

/** How a console command ended: its exit code (null when a signal ended it), or why it could not run. */
export type ConsoleOutcome = { ok: true; exitCode: number | null } | { ok: false; error: string };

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
}
