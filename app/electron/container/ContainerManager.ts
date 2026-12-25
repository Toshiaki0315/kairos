import os from 'node:os';
import { pickShell, resolveLoginShellPath } from './shellPath';
import type { CommandRunner, ContainerState, RunOptions } from './types';

export interface ContainerManagerOptions {
  runner: CommandRunner;
  /** Absolute path to docker-compose.yml for the ROS 2 backend. */
  composePath: string;
  /** Defaults to os.homedir(); injectable for tests. */
  homeDir?: string;
  /** Defaults to process.env; injectable for tests. */
  baseEnv?: NodeJS.ProcessEnv;
  /** Returns the login shell PATH; defaults to asking the user's shell. */
  resolveShellPath?: () => Promise<string | undefined>;
}

export type StateListener = (state: ContainerState) => void;

/** The Colima profile whose socket DOCKER_HOST names. */
const COLIMA_PROFILE = 'default';
/** What a new VM gets. Never given to one that exists: Colima would write it into its settings. */
const NEW_VM_ARGS = ['--vm-type', 'vz', '--cpu', '2', '--memory', '4'];

/** Long enough for a slow shutdown, short enough that quitting the app never hangs for good. */
const COMPOSE_DOWN_TIMEOUT_MS = 60_000;
const COLIMA_STOP_TIMEOUT_MS = 120_000;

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
  private readonly baseEnv: NodeJS.ProcessEnv;
  private readonly homeDir: string;
  private readonly resolveShellPath: () => Promise<string | undefined>;
  private envPromise: Promise<NodeJS.ProcessEnv> | null = null;
  private startedColima = false;

  constructor(options: ContainerManagerOptions) {
    this.runner = options.runner;
    this.composePath = options.composePath;
    this.baseEnv = options.baseEnv ?? process.env;
    this.homeDir = options.homeDir ?? os.homedir();
    this.resolveShellPath =
      options.resolveShellPath ??
      (() =>
        resolveLoginShellPath(this.runner, {
          shell: pickShell(this.baseEnv, accountShell()),
          env: this.baseEnv,
        }));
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
        await this.exec('colima', ['start', ...((await this.isColimaNew()) ? NEW_VM_ARGS : [])]);
        this.startedColima = true;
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
      await this.exec('docker', ['compose', '-f', this.composePath, 'down'], { timeoutMs: COMPOSE_DOWN_TIMEOUT_MS });
      this.setState('idle');
    });
  }

  /** True when this app session started the Colima VM, so the app may offer to stop it again. */
  didStartColima(): boolean {
    return this.startedColima;
  }

  /** Stops the Colima VM, and with it every container running in it. */
  async stopColima(): Promise<void> {
    await this.withErrorState(async () => {
      this.setState('stopping');
      await this.exec('colima', ['stop'], { timeoutMs: COLIMA_STOP_TIMEOUT_MS });
      this.startedColima = false;
      this.setState('idle');
    });
  }

  /**
   * Names of the running containers outside the ROS 2 stack, which stopping Colima would also stop.
   * Empty when Docker cannot be reached.
   */
  async otherRunningContainers(): Promise<string[]> {
    try {
      const all = await this.exec('docker', ['ps', '--format', '{{.Names}}']);
      const own = await this.exec('docker', ['compose', '-f', this.composePath, 'ps', '--format', '{{.Name}}']);
      const ownNames = new Set(toLines(own.stdout));
      return toLines(all.stdout).filter((name) => !ownNames.has(name));
    } catch {
      return [];
    }
  }

  /** Whether there is no VM yet. When that cannot be told, there may be one with a size of its own. */
  private async isColimaNew(): Promise<boolean> {
    try {
      const { stdout } = await this.exec('colima', ['list', '--json']);
      return !toLines(stdout).some((line) => (JSON.parse(line) as { name?: unknown }).name === COLIMA_PROFILE);
    } catch {
      return false;
    }
  }

  private async withErrorState(task: () => Promise<void>): Promise<void> {
    try {
      await task();
    } catch (error) {
      this.setState('error');
      throw error;
    }
  }

  private async exec(command: string, args: string[], options?: RunOptions) {
    return this.runner.run(command, args, await this.commandEnv(), options);
  }

  /**
   * The environment every docker and colima command needs (PATH with Homebrew, DOCKER_HOST for Colima).
   * Built once, on first use.
   */
  commandEnv(): Promise<NodeJS.ProcessEnv> {
    this.envPromise ??= this.resolveShellPath().then((shellPath) =>
      buildCommandEnv(this.baseEnv, this.homeDir, shellPath),
    );
    return this.envPromise;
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

/**
 * GUI apps on macOS do not inherit the shell PATH, so Homebrew paths come first,
 * followed by the login shell PATH (when known) and the inherited PATH.
 */
export function buildCommandEnv(
  baseEnv: NodeJS.ProcessEnv,
  homeDir: string,
  shellPath?: string,
): NodeJS.ProcessEnv {
  const entries = ['/opt/homebrew/bin', '/usr/local/bin', shellPath ?? '', baseEnv.PATH ?? '']
    .flatMap((part) => part.split(':'))
    .filter(Boolean);
  return {
    ...baseEnv,
    PATH: [...new Set(entries)].join(':'),
    DOCKER_HOST: `unix://${homeDir}/.colima/default/docker.sock`,
  };
}

function toLines(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

function accountShell(): string | undefined {
  try {
    return os.userInfo().shell ?? undefined;
  } catch {
    return undefined;
  }
}
