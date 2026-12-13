import { PythonNodeRunner, type CommandLineRunner } from './PythonNodeRunner';

/** Every running node holds a docker client on the Mac and a Python process in the container. */
export const MAX_RUNNING_NODES = 5;

/**
 * Runs several Python nodes written in the app at the same time, told apart by name.
 * Each one gets a console of its own, so its output and its stop are its own too.
 */
export class PythonNodeManager {
  private readonly runners = new Map<string, PythonNodeRunner>();

  /** `createConsole` makes what one node runs in (a ContainerConsole). */
  constructor(private readonly createConsole: () => CommandLineRunner) {}

  /** Names of the nodes running now, sorted. */
  running(): string[] {
    return [...this.runners.keys()].sort();
  }

  /** Resolves when the node has ended. Rejects when it cannot be started. */
  async run(name: string, code: string, onOutput: (chunk: string) => void): Promise<{ exitCode: number | null }> {
    if (this.runners.has(name)) throw new Error(`A node named "${name}" is already running.`);
    if (this.runners.size >= MAX_RUNNING_NODES) {
      throw new Error(`At most ${MAX_RUNNING_NODES} nodes can run at the same time.`);
    }
    const runner = new PythonNodeRunner(this.createConsole());
    this.runners.set(name, runner);
    try {
      return await runner.run(name, code, onOutput);
    } finally {
      this.runners.delete(name);
    }
  }

  /** Interrupts the named node like Ctrl+C; a second call kills it. Does nothing when it is not running. */
  async stop(name: string): Promise<void> {
    await this.runners.get(name)?.stop();
  }

  /**
   * Ends the nodes running now for good, as when their window is gone: interrupts each, then
   * kills it. A node started meanwhile is left alone.
   */
  async endAll(): Promise<void> {
    const runners = [...this.runners.values()];
    await Promise.all(
      runners.map(async (runner) => {
        await runner.stop();
        await runner.stop();
      }),
    );
  }

  async stopAll(): Promise<void> {
    await Promise.all([...this.runners.values()].map((runner) => runner.stop()));
  }
}
