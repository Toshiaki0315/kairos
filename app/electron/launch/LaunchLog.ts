import type { CommandRunner, CommandStreamer, RunningCommand } from '../container/types';
import { LAUNCH_TAIL_LINES } from '../ipc';

export interface LaunchLogOptions {
  streamer: CommandStreamer;
  runner: CommandRunner;
  /** Absolute path to docker-compose.yml for the ROS 2 backend. */
  composePath: string;
  /** Environment for docker: PATH with Homebrew and DOCKER_HOST for Colima. */
  env: () => Promise<NodeJS.ProcessEnv>;
}

const SERVICE = 'ros2';
const READ_TIMEOUT_MS = 10_000;

/** What the ROS 2 container runs (the CMD in docker/Dockerfile). */
export const LAUNCH_COMMAND = 'ros2 launch kairos_nodes kairos.launch.py';
/** Where colcon installs that launch file in the container. */
export const LAUNCH_FILE = '/ros2_ws/install/kairos_nodes/share/kairos_nodes/launch/kairos.launch.py';
/** How much of the log follow() starts from; the launch tab shows no more than this. */
export const TAIL_LINES = LAUNCH_TAIL_LINES;

/**
 * A line launch writes itself ("[INFO] [device_manager-3]: process started with pid [28]"), as
 * opposed to a line a process prints, which starts with the process name instead of a level.
 */
const LAUNCH_LINE = /^\S+ \[(DEBUG|INFO|WARNING|WARN|ERROR|FATAL)\] \[/;

/**
 * Reads what `ros2 launch` in the ROS 2 container says, for the launch tab: the launch file it
 * runs, the lines that say when processes start and end, and the log as it grows.
 */
export class LaunchLog {
  private readonly streamer: CommandStreamer;
  private readonly runner: CommandRunner;
  private readonly composePath: string;
  private readonly env: () => Promise<NodeJS.ProcessEnv>;
  private following: RunningCommand | null = null;

  constructor(options: LaunchLogOptions) {
    this.streamer = options.streamer;
    this.runner = options.runner;
    this.composePath = options.composePath;
    this.env = options.env;
  }

  /** The launch file as it is in the container, which is what actually runs. */
  async readFile(): Promise<string> {
    const args = [...this.compose(), 'exec', '-T', SERVICE, 'cat', LAUNCH_FILE];
    const { stdout } = await this.runner.run('docker', args, await this.env(), { timeoutMs: READ_TIMEOUT_MS });
    return stdout;
  }

  /**
   * launch's own lines from the whole log. They are few, but the first of them (processes
   * starting) soon fall out of the last TAIL_LINES lines of a stack that has run for a while.
   * The log is read as a stream so that only these lines are kept, however long it has grown.
   */
  async lifecycle(): Promise<string[]> {
    const args = [...this.compose(), 'logs', '--no-log-prefix', '--timestamps', '--no-color', SERVICE];
    const kept: string[] = [];
    let partial = '';
    let other = '';
    const keep = (line: string) => {
      if (LAUNCH_LINE.test(line)) kept.push(line);
      else if (other.length < 2000) other += `${line}\n`;
    };
    const running = this.streamer.stream('docker', args, await this.env(), (chunk) => {
      const lines = (partial + chunk).split('\n');
      partial = lines.pop() ?? '';
      lines.forEach(keep);
    });
    const code = await running.exit;
    if (partial !== '') keep(partial);
    if (code !== 0) throw new Error(`docker ${args.join(' ')} failed: ${other.trim() || `exit code ${code}`}`);
    return kept;
  }

  /**
   * Passes on the last TAIL_LINES lines of the log, then every new line, until unfollow() or the
   * next follow(). The command ends by itself when the container stops.
   */
  async follow(onOutput: (chunk: string) => void): Promise<void> {
    this.unfollow();
    const args = [
      ...this.compose(),
      'logs',
      '--follow',
      '--tail',
      String(TAIL_LINES),
      '--no-log-prefix',
      '--timestamps',
      '--no-color',
      SERVICE,
    ];
    const env = await this.env();
    // A follow() or unfollow() may have come while the environment was being read.
    this.unfollow();
    // Output arrives asynchronously, so `running` is set by then. A reader that was replaced or
    // stopped may still deliver a last chunk; it is dropped.
    const running: RunningCommand = this.streamer.stream('docker', args, env, (chunk) => {
      if (this.following === running) onOutput(chunk);
    });
    this.following = running;
    running.exit
      .catch(() => undefined)
      .finally(() => {
        if (this.following === running) this.following = null;
      });
  }

  unfollow(): void {
    const current = this.following;
    this.following = null;
    current?.kill();
  }

  private compose(): string[] {
    return ['compose', '-f', this.composePath];
  }
}
