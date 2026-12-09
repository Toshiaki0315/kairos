import { describe, expect, it, vi } from 'vitest';
import { pickShell, resolveLoginShellPath } from './shellPath';
import type { CommandRunner } from './types';

function runnerReturning(stdout: string): CommandRunner {
  return { run: vi.fn(async () => ({ stdout, stderr: '' })) };
}

describe('resolveLoginShellPath', () => {
  it('runs the shell as an interactive login shell with a timeout', async () => {
    const runner = runnerReturning('__KAIROS_PATH_START__/a:/b__KAIROS_PATH_END__');
    const env = { HOME: '/fake/home' };

    await resolveLoginShellPath(runner, { shell: '/bin/zsh', env, timeoutMs: 1234 });

    const [command, args, passedEnv, options] = vi.mocked(runner.run).mock.calls[0];
    expect(command).toBe('/bin/zsh');
    expect(args[0]).toBe('-ilc');
    expect(args[1]).toContain('$PATH');
    expect(passedEnv).toBe(env);
    expect(options).toEqual({ timeoutMs: 1234 });
  });

  it('extracts PATH even when shell startup files print other output', async () => {
    const runner = runnerReturning(
      'Welcome!\nnvm: using node 22\n__KAIROS_PATH_START__/custom/bin:/usr/bin__KAIROS_PATH_END__\nbye\n',
    );
    await expect(resolveLoginShellPath(runner, { shell: '/bin/zsh', env: {} })).resolves.toBe(
      '/custom/bin:/usr/bin',
    );
  });

  it('returns undefined when the shell fails or times out', async () => {
    const runner: CommandRunner = { run: vi.fn(async () => Promise.reject(new Error('timed out'))) };
    await expect(resolveLoginShellPath(runner, { shell: '/bin/zsh', env: {} })).resolves.toBeUndefined();
  });

  it('returns undefined when the output has no PATH', async () => {
    await expect(
      resolveLoginShellPath(runnerReturning('nothing here'), { shell: '/bin/zsh', env: {} }),
    ).resolves.toBeUndefined();
    await expect(
      resolveLoginShellPath(runnerReturning('__KAIROS_PATH_START____KAIROS_PATH_END__'), { shell: '/bin/zsh', env: {} }),
    ).resolves.toBeUndefined();
  });
});

describe('pickShell', () => {
  it('prefers $SHELL, then the account shell, then zsh', () => {
    expect(pickShell({ SHELL: '/opt/homebrew/bin/fish' }, '/bin/bash')).toBe('/opt/homebrew/bin/fish');
    expect(pickShell({}, '/bin/bash')).toBe('/bin/bash');
    expect(pickShell({}, undefined)).toBe('/bin/zsh');
  });
});
