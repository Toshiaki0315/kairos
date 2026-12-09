import { execFile } from 'node:child_process';
import type { CommandResult, CommandRunner, RunOptions } from './types';

/** CommandRunner backed by child_process.execFile (no shell, so arguments are not interpreted). */
export class NodeCommandRunner implements CommandRunner {
  run(command: string, args: string[], env: NodeJS.ProcessEnv, options: RunOptions = {}): Promise<CommandResult> {
    const { timeoutMs = 0 } = options;
    return new Promise((resolve, reject) => {
      execFile(command, args, { env, encoding: 'utf8', timeout: timeoutMs }, (error, stdout, stderr) => {
        if (error) {
          const timedOut = timeoutMs > 0 && error.killed;
          const detail = timedOut ? `timed out after ${timeoutMs}ms` : stderr.trim() || error.message;
          reject(new Error(`${[command, ...args].join(' ')} failed: ${detail}`, { cause: error }));
          return;
        }
        resolve({ stdout, stderr });
      });
    });
  }
}
