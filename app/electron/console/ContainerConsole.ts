import type { CommandRunner, CommandStreamer, RunningCommand } from '../container/types';

export interface ContainerConsoleOptions {
  streamer: CommandStreamer;
  runner: CommandRunner;
  /** Absolute path to docker-compose.yml for the ROS 2 backend. */
  composePath: string;
  /** Environment for docker: PATH with Homebrew and DOCKER_HOST for Colima. */
  env: () => Promise<NodeJS.ProcessEnv>;
}

export interface ConsoleRunResult {
  /** null when a signal ended the command. */
  exitCode: number | null;
}

const SERVICE = 'ros2';
const PID_MARKER = '__KAIROS_CONSOLE_PID__';
const PID_LINE = new RegExp(`^${PID_MARKER}(\\d+)$`);
const SIGNAL_TIMEOUT_MS = 10_000;

/**
 * Runs inside the container, in a new session so the command and everything it starts form one
 * process group. It prints the group id first, which is how stop() finds what to signal, and
 * sends stderr to stdout so both arrive in order.
 */
const WRAPPER = `echo "${PID_MARKER}$$"; exec 2>&1; eval "$1"`;

/**
 * How long stop() waits for the process id of a command that was only just started. Without it
 * only the docker client on the Mac could be ended, and the command would go on in the container.
 */
export const PID_WAIT_MS = 2000;

type Current = {
  running: RunningCommand;
  pid: number | null;
  interrupted: boolean;
  /** Resolves once the first line told the process id or turned out not to, or the command ended. */
  pidSettled: Promise<void>;
};

/**
 * Runs command lines in the ROS 2 container for the console tab, one at a time.
 * The command line is handed to bash in the container as a single argument; no shell on the Mac sees it.
 */
export class ContainerConsole {
  private readonly streamer: CommandStreamer;
  private readonly runner: CommandRunner;
  private readonly composePath: string;
  private readonly env: () => Promise<NodeJS.ProcessEnv>;
  private current: Current | null = null;
  private starting = false;

  constructor(options: ContainerConsoleOptions) {
    this.streamer = options.streamer;
    this.runner = options.runner;
    this.composePath = options.composePath;
    this.env = options.env;
  }

  isRunning(): boolean {
    return this.starting || this.current !== null;
  }

  async run(commandLine: string, onOutput: (chunk: string) => void): Promise<ConsoleRunResult> {
    const line = commandLine.trim();
    if (line === '') throw new Error('The command line is empty.');
    if (this.isRunning()) throw new Error('A command is already running.');

    this.starting = true;
    let current: Current;
    // Output is held back until the first line is complete, because that line may be the process id.
    let head: string | null = '';
    let settlePid!: () => void;
    const pidSettled = new Promise<void>((resolve) => {
      settlePid = resolve;
    });
    try {
      const args = [
        ...this.composeExec(),
        '-e',
        // Python buffers its output when it is not writing to a terminal; the console wants it at once.
        'PYTHONUNBUFFERED=1',
        SERVICE,
        '/kairos_entrypoint.sh',
        'setsid',
        '-w',
        'bash',
        '-c',
        WRAPPER,
        'kairos-console',
        line,
      ];
      const running = this.streamer.stream('docker', args, await this.env(), (chunk) => {
        if (head === null) {
          onOutput(chunk);
          return;
        }
        head += chunk;
        const end = head.indexOf('\n');
        if (end === -1 && PID_MARKER.startsWith(head.slice(0, PID_MARKER.length))) return;
        const pid = end === -1 ? null : PID_LINE.exec(head.slice(0, end));
        const rest = pid ? head.slice(end + 1) : head;
        if (pid) current.pid = Number(pid[1]);
        head = null;
        settlePid();
        if (rest !== '') onOutput(rest);
      });
      current = { running, pid: null, interrupted: false, pidSettled };
      this.current = current;
    } finally {
      this.starting = false;
    }

    try {
      const exitCode = await current.running.exit;
      if (head) onOutput(head);
      return { exitCode };
    } finally {
      this.current = null;
      settlePid();
    }
  }

  /**
   * Stops the running command: the first call interrupts it like Ctrl+C, a second call kills it.
   * Signalling the process group inside the container matters, because ending the docker client
   * on the Mac would leave the command running there.
   */
  async stop(): Promise<void> {
    const current = this.current;
    if (current) await this.signal(current);
  }

  /**
   * Ends the running command for good, as when its window is gone: interrupts it, then kills what
   * is still there. Only that command: one started meanwhile is left alone.
   */
  async end(): Promise<void> {
    const current = this.current;
    if (!current) return;
    await this.signal(current);
    if (this.current === current) await this.signal(current);
  }

  private async signal(current: Current): Promise<void> {
    const force = current.interrupted;
    current.interrupted = true;

    if (current.pid === null) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const late = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, PID_WAIT_MS);
      });
      await Promise.race([current.pidSettled, late]);
      clearTimeout(timer);
      // It ended meanwhile: whatever runs now is another command.
      if (this.current !== current) return;
    }

    let delivered = false;
    if (current.pid !== null) {
      try {
        const args = [...this.composeExec(), SERVICE, 'kill', force ? '-KILL' : '-INT', '--', `-${current.pid}`];
        await this.runner.run('docker', args, await this.env(), { timeoutMs: SIGNAL_TIMEOUT_MS });
        delivered = true;
      } catch {
        // The container may be gone already; ending the client below is all that is left to do.
      }
    }
    if (force || !delivered) current.running.kill();
  }

  private composeExec(): string[] {
    return ['compose', '-f', this.composePath, 'exec', '-T'];
  }
}
