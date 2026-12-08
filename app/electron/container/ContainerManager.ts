import os from 'node:os';
import type { CommandRunner, ContainerState } from './types';

export interface ContainerManagerOptions {
  runner: CommandRunner;
  /** Absolute path to docker-compose.yml for the ROS 2 backend. */
  composePath: string;
  /** Defaults to os.homedir(); injectable for tests. */
  homeDir?: string;
  /** Defaults to process.env; injectable for tests. */
  baseEnv?: NodeJS.ProcessEnv;
}

export type StateListener = (state: ContainerState) => void;

const COLIMA_START_ARGS = ['start', '--vm-type', 'vz', '--cpu', '2', '--memory', '4'];

const TRANSITION_STATES: ReadonlySet<ContainerState> = new Set([
  'checking',
  'starting_colima',
  'starting_ros2',
  'stopping',
]);

export const COLIMA_INSTALL_HINT =
  'Colima or Docker CLI was not found. Install them with Homebrew: brew install colima docker docker-compose';

/**
 * Manages the Colima VM and the ROS 2 compose stack from the Electron main process.
 */
export class ContainerManager {
  private state: ContainerState = 'idle';
  private readonly listeners = new Set<StateListener>();
  private readonly runner: CommandRunner;
  private readonly composePath: string;
  private readonly env: NodeJS.ProcessEnv;

  constructor(options: ContainerManagerOptions) {
    this.runner = options.runner;
    this.composePath = options.composePath;
    this.env = buildCommandEnv(options.baseEnv ?? process.env, options.homeDir ?? os.homedir());
  }

  getState(): ContainerState {
    return this.state;
  }

  onStateChange(listener: StateListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async ensureColimaInstalled(): Promise<boolean> {
    return (await this.succeeds('which', ['colima'])) && (await this.succeeds('which', ['docker']));
  }

  async start(): Promise<void> {
    await this.withErrorState(async () => {
      this.setState('checking');
      if (!(await this.ensureColimaInstalled())) {
        throw new Error(COLIMA_INSTALL_HINT);
      }

      if (!(await this.succeeds('colima', ['status']))) {
        this.setState('starting_colima');
        await this.exec('colima', COLIMA_START_ARGS);
      }

      this.setState('starting_ros2');
      await this.exec('docker', ['compose', '-f', this.composePath, 'up', '-d', '--build']);
      this.setState('running');
    });
  }

  /**
   * Re-reads whether the ROS 2 stack is running, e.g. when the app starts while
   * the stack is already up. Leaves in-progress transitions untouched.
   */
  async refresh(): Promise<ContainerState> {
    if (TRANSITION_STATES.has(this.state)) return this.state;
    let running = false;
    try {
      const { stdout } = await this.exec('docker', ['compose', '-f', this.composePath, 'ps', '--status', 'running', '--quiet']);
      running = stdout.trim().length > 0;
    } catch {
      // Colima or Docker is unavailable, so nothing can be running.
    }
    if (!TRANSITION_STATES.has(this.state)) {
      const next = running ? 'running' : 'idle';
      if (next !== this.state) this.setState(next);
    }
    return this.state;
  }

  /** Stops the ROS 2 stack only; Colima keeps running so other work is not affected. */
  async stop(): Promise<void> {
    await this.withErrorState(async () => {
      this.setState('stopping');
      await this.exec('docker', ['compose', '-f', this.composePath, 'down']);
      this.setState('idle');
    });
  }

  private async withErrorState(task: () => Promise<void>): Promise<void> {
    try {
      await task();
    } catch (error) {
      this.setState('error');
      throw error;
    }
  }

  private async exec(command: string, args: string[]) {
    return this.runner.run(command, args, this.env);
  }

  private async succeeds(command: string, args: string[]): Promise<boolean> {
    try {
      await this.exec(command, args);
      return true;
    } catch {
      return false;
    }
  }

  private setState(next: ContainerState): void {
    this.state = next;
    for (const listener of this.listeners) {
      listener(next);
    }
  }
}

/** GUI apps on macOS do not inherit the shell PATH, so Homebrew paths are added explicitly. */
export function buildCommandEnv(baseEnv: NodeJS.ProcessEnv, homeDir: string): NodeJS.ProcessEnv {
  return {
    ...baseEnv,
    PATH: `/opt/homebrew/bin:/usr/local/bin:${baseEnv.PATH ?? ''}`,
    DOCKER_HOST: `unix://${homeDir}/.colima/default/docker.sock`,
  };
}
