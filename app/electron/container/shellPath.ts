import type { CommandRunner } from './types';

const START = '__KAIROS_PATH_START__';
const END = '__KAIROS_PATH_END__';
// Markers let us ignore anything shell startup files print (greetings, version managers, ...).
const PRINT_PATH = `printf '${START}%s${END}' "$PATH"`;

export const DEFAULT_SHELL_TIMEOUT_MS = 5000;

export interface LoginShellOptions {
  shell: string;
  env: NodeJS.ProcessEnv;
  timeoutMs?: number;
}

/**
 * Reads PATH as the user's login shell sets it up. Apps launched from Finder or
 * the Dock only get launchd's minimal PATH, which misses tools installed by
 * Homebrew, Rancher Desktop, OrbStack and the like.
 * Returns undefined when the shell fails, hangs or prints no PATH.
 */
export async function resolveLoginShellPath(
  runner: CommandRunner,
  { shell, env, timeoutMs = DEFAULT_SHELL_TIMEOUT_MS }: LoginShellOptions,
): Promise<string | undefined> {
  try {
    const { stdout } = await runner.run(shell, ['-ilc', PRINT_PATH], env, { timeoutMs });
    const start = stdout.indexOf(START);
    const end = stdout.indexOf(END, start);
    if (start === -1 || end === -1) return undefined;
    const path = stdout.slice(start + START.length, end).trim();
    return path || undefined;
  } catch {
    return undefined;
  }
}

export function pickShell(env: NodeJS.ProcessEnv, accountShell: string | undefined): string {
  return env.SHELL || accountShell || '/bin/zsh';
}
