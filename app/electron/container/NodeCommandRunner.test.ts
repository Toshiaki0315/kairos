import { describe, it, expect } from 'vitest';
import { NodeCommandRunner } from './NodeCommandRunner';

// Uses the current Node binary so the test does not depend on PATH.
const NODE = process.execPath;

describe('NodeCommandRunner', () => {
  const runner = new NodeCommandRunner();

  it('resolves with stdout and stderr of a successful command', async () => {
    const result = await runner.run(
      NODE,
      ['-e', 'process.stdout.write("out"); process.stderr.write("err")'],
      {},
    );
    expect(result).toEqual({ stdout: 'out', stderr: 'err' });
  });

  it('passes the given env to the child process', async () => {
    const result = await runner.run(NODE, ['-e', 'process.stdout.write(process.env.KAIROS_TEST ?? "")'], {
      KAIROS_TEST: 'hello',
    });
    expect(result.stdout).toBe('hello');
  });

  it('rejects with stderr in the message when the command exits non-zero', async () => {
    await expect(
      runner.run(NODE, ['-e', 'process.stderr.write("boom"); process.exit(3)'], {}),
    ).rejects.toThrow(/boom/);
  });

  it('kills the command and rejects when it exceeds the timeout', async () => {
    const started = Date.now();
    await expect(
      runner.run(NODE, ['-e', 'setTimeout(() => {}, 10000)'], {}, { timeoutMs: 200 }),
    ).rejects.toThrow(/timed out/);
    expect(Date.now() - started).toBeLessThan(5000);
  });
});
