import { execFile, spawn } from 'node:child_process';
import type { CommandResult, CommandRunner, CommandStreamer, RunningCommand, RunOptions } from './types';

/**
 * How much a command may print. child_process allows 1 MiB by default and kills the command at
 * more, which the first `docker compose up --build` can reach.
 */
const MAX_OUTPUT_BYTES = 64 * 1024 * 1024;

/** The most of one argument an error message repeats. */
const MAX_ARGUMENT_CHARS = 80;

/**
 * Names a command for an error message. A long argument is cut short: a learner's node goes to the
 * container as one Base64 argument, which would bury the reason the command failed.
 */
export function describeCommand(command: string, args: string[]): string {
  const short = (arg: string) => (arg.length > MAX_ARGUMENT_CHARS ? `${arg.slice(0, MAX_ARGUMENT_CHARS)}…` : arg);
  return [command, ...args.map(short)].join(' ');
}

/** CommandRunner and CommandStreamer backed by child_process (no shell, so arguments are not interpreted). */
export class NodeCommandRunner implements CommandRunner, CommandStreamer {
  run(command: string, args: string[], env: NodeJS.ProcessEnv, options: RunOptions = {}): Promise<CommandResult> {
    const { timeoutMs = 0 } = options;
    return new Promise((resolve, reject) => {
      execFile(command, args, { env, encoding: 'utf8', timeout: timeoutMs, maxBuffer: MAX_OUTPUT_BYTES }, (error, stdout, stderr) => {
        if (error) {
          const timedOut = timeoutMs > 0 && error.killed;
          const detail = timedOut ? `timed out after ${timeoutMs}ms` : stderr.trim() || error.message;
          reject(new Error(`${describeCommand(command, args)} failed: ${detail}`, { cause: error }));
          return;
        }
        resolve({ stdout, stderr });
      });
    });
  }

  stream(command: string, args: string[], env: NodeJS.ProcessEnv, onOutput: (chunk: string) => void): RunningCommand {
    // stdin is closed, so a command that waits for input ends instead of hanging.
    const child = spawn(command, args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.setEncoding('utf8').on('data', onOutput);
    child.stderr.setEncoding('utf8').on('data', onOutput);
    const exit = new Promise<number | null>((resolve, reject) => {
      child.once('error', (error) => {
        reject(new Error(`${describeCommand(command, args)} failed: ${error.message}`, { cause: error }));
      });
      child.once('close', (code) => resolve(code));
    });
    return { exit, kill: () => void child.kill() };
  }
}
