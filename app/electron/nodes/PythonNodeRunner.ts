/** What runs a command line in the ROS 2 container and streams its output (ContainerConsole does). */
export interface CommandLineRunner {
  run(commandLine: string, onOutput: (chunk: string) => void): Promise<{ exitCode: number | null }>;
  stop(): Promise<void>;
  isRunning(): boolean;
}

/** Where the nodes written in the app are kept inside the container; gone when the container is. */
const NODE_DIR = '/tmp/kairos_nodes';

/** Also a file name and part of a command line, so only what is safe in both. */
export const NODE_NAME = /^[a-z][a-z0-9_]{0,39}$/;

/**
 * The code travels as one argument of a command; Linux allows about 128 KiB for one.
 * Base64 makes it a third longer, so this leaves room.
 */
export const MAX_CODE_BYTES = 64 * 1024;

/**
 * Runs a Python node written in the app: the code is written to a file in the ROS 2 container
 * and started with python3 there. It runs in the container the rest of the stack runs in, with
 * the same rights as a command typed in the console tab.
 */
export class PythonNodeRunner {
  constructor(private readonly console: CommandLineRunner) {}

  isRunning(): boolean {
    return this.console.isRunning();
  }

  /** Resolves when the node has ended. Rejects when the name or the code cannot be run. */
  async run(
    name: string,
    code: string,
    onOutput: (chunk: string) => void,
  ): Promise<{ exitCode: number | null }> {
    if (!NODE_NAME.test(name)) {
      throw new Error(
        'The node name must start with a lowercase letter and use only lowercase letters, digits and "_" (at most 40).',
      );
    }
    if (code.trim() === '') throw new Error('The code is empty.');
    const bytes = Buffer.from(code, 'utf8');
    if (bytes.length > MAX_CODE_BYTES) throw new Error(`The code is too long (at most ${MAX_CODE_BYTES} bytes).`);

    const file = `${NODE_DIR}/${name}.py`;
    // Base64 keeps every character of the code out of the shell's hands.
    const encoded = bytes.toString('base64');
    // `exec` makes python3 the process the stop signal reaches.
    return this.console.run(
      `mkdir -p ${NODE_DIR} && echo ${encoded} | base64 -d > ${file} && exec python3 ${file}`,
      onOutput,
    );
  }

  /** Interrupts the node like Ctrl+C; a second call kills it. */
  stop(): Promise<void> {
    return this.console.stop();
  }
}
