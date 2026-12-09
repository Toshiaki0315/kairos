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

export type ContainerState =
  | 'idle'
  | 'checking'
  | 'starting_colima'
  | 'starting_ros2'
  | 'running'
  | 'stopping'
  | 'error';
