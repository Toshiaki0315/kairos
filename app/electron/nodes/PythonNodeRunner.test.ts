import { describe, expect, it, vi } from 'vitest';
import { MAX_CODE_BYTES, PythonNodeRunner, type CommandLineRunner } from './PythonNodeRunner';

/** A console that records the command lines it is given and ends them when the test says so. */
function setup() {
  const lines: string[] = [];
  let emit: (chunk: string) => void = () => {};
  let finish: (exitCode: number | null) => void = () => {};
  let running = false;
  const console: CommandLineRunner = {
    run: vi.fn((commandLine: string, onOutput: (chunk: string) => void) => {
      lines.push(commandLine);
      emit = onOutput;
      running = true;
      return new Promise<{ exitCode: number | null }>((resolve) => {
        finish = (exitCode) => {
          running = false;
          resolve({ exitCode });
        };
      });
    }),
    stop: vi.fn(async () => {}),
    isRunning: () => running,
  };
  const runner = new PythonNodeRunner(console);
  return { runner, console, lines, emit: (chunk: string) => emit(chunk), finish: (code: number | null) => finish(code) };
}

/** What the command line writes into the file: the base64 text between `echo` and the pipe, decoded. */
function writtenCode(line: string): string {
  const encoded = / echo ([A-Za-z0-9+/=]*) \| base64 -d > /.exec(line)?.[1];
  if (encoded === undefined) throw new Error(`no code in: ${line}`);
  return Buffer.from(encoded, 'base64').toString('utf8');
}

const CODE = `import rclpy  # 日本語のコメント
print("it's $HOME; \`date\` && echo done")
`;

describe('PythonNodeRunner', () => {
  it('writes the code to a file named after the node, then runs it with python3', () => {
    const { runner, lines } = setup();

    void runner.run('my_node', CODE, () => {});

    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^mkdir -p \/tmp\/kairos_nodes && echo [A-Za-z0-9+/=]+ \| base64 -d > \/tmp\/kairos_nodes\/my_node\.py && exec python3 \/tmp\/kairos_nodes\/my_node\.py$/);
  });

  it('carries the code unchanged, whatever quotes, shell characters or non-ASCII text it has', () => {
    const { runner, lines } = setup();

    void runner.run('my_node', CODE, () => {});

    expect(writtenCode(lines[0])).toBe(CODE);
    // Nothing of the code reaches the shell as text.
    expect(lines[0]).not.toContain('$HOME');
    expect(lines[0]).not.toContain('`');
  });

  it('passes on the output and the exit code', async () => {
    const { runner, emit, finish } = setup();
    const output: string[] = [];

    const result = runner.run('my_node', CODE, (chunk) => output.push(chunk));
    emit('hello\n');
    finish(1);

    await expect(result).resolves.toEqual({ exitCode: 1 });
    expect(output).toEqual(['hello\n']);
  });

  it.each(['', 'my node', '../etc', 'a;b', '9lives', 'Upper', 'a'.repeat(41), 'x/y', 'a.b'])(
    'refuses the node name %j without running anything',
    async (name) => {
      const { runner, console } = setup();

      await expect(runner.run(name, CODE, () => {})).rejects.toThrow(/node name/i);
      expect(console.run).not.toHaveBeenCalled();
    },
  );

  it('refuses empty code', async () => {
    const { runner, console } = setup();

    await expect(runner.run('my_node', '  \n', () => {})).rejects.toThrow(/empty/i);
    expect(console.run).not.toHaveBeenCalled();
  });

  it('refuses code that is too long to hand to the container in one command', async () => {
    const { runner, console } = setup();
    const fits = 'x'.repeat(MAX_CODE_BYTES);

    void runner.run('my_node', fits, () => {});
    expect(console.run).toHaveBeenCalledTimes(1);

    // Counted in bytes: one more character of three bytes is over the limit.
    const { runner: second, console: secondConsole } = setup();
    await expect(second.run('my_node', `${fits.slice(2)}あ`, () => {})).rejects.toThrow(/too long/i);
    expect(secondConsole.run).not.toHaveBeenCalled();
  });

  it('stops the node and says whether one is running through the console it runs in', async () => {
    const { runner, console, finish } = setup();
    expect(runner.isRunning()).toBe(false);

    const result = runner.run('my_node', CODE, () => {});
    expect(runner.isRunning()).toBe(true);

    await runner.stop();
    expect(console.stop).toHaveBeenCalledTimes(1);

    finish(null);
    await result;
    expect(runner.isRunning()).toBe(false);
  });
});
