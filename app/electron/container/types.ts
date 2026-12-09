export interface CommandResult {
  stdout: string;
  stderr: string;
}

export interface RunOptions {
  /** Kill the command and reject if it runs longer than this. */
  timeoutMs?: number;
}

/**
 * Abstraction over child_process so ContainerManager can be unit tested.
 * Implementations must reject when the command exits with a non-zero code.
 */
export interface CommandRunner {
  run(command: string, args: string[], env: NodeJS.ProcessEnv, options?: RunOptions): Promise<CommandResult>;
}

/** A command started by CommandStreamer that may still be running. */
export interface RunningCommand {
  /** Resolves with the exit code, or null when a signal ended the command; rejects when it could not be started. */
  exit: Promise<number | null>;
  kill(): void;
}

/** Runs a command and hands over its output (stdout and stderr) while it is still running. */
export interface CommandStreamer {
  stream(command: string, args: string[], env: NodeJS.ProcessEnv, onOutput: (chunk: string) => void): RunningCommand;
}

export type ContainerState =
  | 'idle'
  | 'checking'
  | 'starting_colima'
  | 'starting_ros2'
  | 'running'
  | 'stopping'
  | 'error';
