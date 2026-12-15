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

  it('takes more output than the megabyte child_process allows by default, as a first build prints', async () => {
    const result = await runner.run(NODE, ['-e', 'process.stderr.write("x".repeat(2 * 1024 * 1024))'], {});
    expect(result.stderr).toHaveLength(2 * 1024 * 1024);
  });

  it('rejects with stderr in the message when the command exits non-zero', async () => {
    await expect(
      runner.run(NODE, ['-e', 'process.stderr.write("boom"); process.exit(3)'], {}),
    ).rejects.toThrow(/boom/);
  });

  it('names the command that failed without repeating a long argument in full', async () => {
    // A learner's node goes to the container as one Base64 argument of many thousand characters.
    const long = 'A'.repeat(5000);
    const failure = runner.run(NODE, ['-e', 'process.stderr.write("boom"); process.exit(3)', long], {});

    await expect(failure).rejects.toThrow(/boom/);
    const message = await failure.then(
      () => '',
      (error: Error) => error.message,
    );
    expect(message).toContain(NODE);
    expect(message).toContain('AAAA…');
    expect(message.length).toBeLessThan(500);
  });

  it('kills the command and rejects when it exceeds the timeout', async () => {
    const started = Date.now();
    await expect(
      runner.run(NODE, ['-e', 'setTimeout(() => {}, 10000)'], {}, { timeoutMs: 200 }),
    ).rejects.toThrow(/timed out/);
    expect(Date.now() - started).toBeLessThan(5000);
  });
});

describe('NodeCommandRunner.stream', () => {
  const runner = new NodeCommandRunner();

  it('delivers stdout and stderr as they arrive and resolves with the exit code', async () => {
    const chunks: string[] = [];
    const running = runner.stream(
      NODE,
      ['-e', 'process.stdout.write("out"); process.stderr.write("err"); process.exitCode = 4'],
      {},
      (chunk) => chunks.push(chunk),
    );

    await expect(running.exit).resolves.toBe(4);
    expect(chunks.join('')).toContain('out');
    expect(chunks.join('')).toContain('err');
  });

  it('delivers output before the command ends', async () => {
    let running: ReturnType<NodeCommandRunner['stream']> | undefined;
    const first = new Promise<string>((resolve) => {
      running = runner.stream(NODE, ['-e', 'console.log("ready"); setTimeout(() => {}, 10000)'], {}, resolve);
    });

    await expect(first).resolves.toBe('ready\n');
    running?.kill();
    await expect(running?.exit).resolves.toBeNull();
  });

  it('passes the given env to the child process', async () => {
    const chunks: string[] = [];
    const running = runner.stream(NODE, ['-e', 'process.stdout.write(process.env.KAIROS_TEST ?? "")'], { KAIROS_TEST: 'hello' }, (c) =>
      chunks.push(c),
    );

    await running.exit;
    expect(chunks.join('')).toBe('hello');
  });

  it('rejects when the command cannot be started', async () => {
    const running = runner.stream('/nonexistent/kairos-command', [], {}, () => {});

    await expect(running.exit).rejects.toThrow(/kairos-command/);
  });
});
