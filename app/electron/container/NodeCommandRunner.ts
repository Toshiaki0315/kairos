import { execFile } from 'node:child_process';
import type { CommandResult, CommandRunner } from './types';

/** CommandRunner backed by child_process.execFile (no shell, so arguments are not interpreted). */
export class NodeCommandRunner implements CommandRunner {
  run(command: string, args: string[], env: NodeJS.ProcessEnv): Promise<CommandResult> {
    return new Promise((resolve, reject) => {
      execFile(command, args, { env, encoding: 'utf8' }, (error, stdout, stderr) => {
        if (error) {
          const detail = stderr.trim() || error.message;
          reject(new Error(`${[command, ...args].join(' ')} failed: ${detail}`, { cause: error }));
          return;
        }
        resolve({ stdout, stderr });
      });
    });
  }
}
