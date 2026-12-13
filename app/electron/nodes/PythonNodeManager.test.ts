import { describe, expect, it, vi } from 'vitest';
import { MAX_RUNNING_NODES, PythonNodeManager } from './PythonNodeManager';
import type { CommandLineRunner } from './PythonNodeRunner';

type FakeConsole = CommandLineRunner & {
  line: string | null;
  emit: (chunk: string) => void;
  finish: (exitCode: number | null) => void;
};

/** Consoles that run until the test ends them; one is made for every node started. */
function setup() {
  const consoles: FakeConsole[] = [];
  const createConsole = (): CommandLineRunner => {
    let running = false;
    const fake: FakeConsole = {
      line: null,
      emit: () => {},
      finish: () => {},
      run: vi.fn((commandLine: string, onOutput: (chunk: string) => void) => {
        fake.line = commandLine;
        fake.emit = onOutput;
        running = true;
        return new Promise<{ exitCode: number | null }>((resolve) => {
          fake.finish = (exitCode) => {
            running = false;
            resolve({ exitCode });
          };
        });
      }),
      stop: vi.fn(async () => {}),
      isRunning: () => running,
    };
    consoles.push(fake);
    return fake;
  };
  return { manager: new PythonNodeManager(createConsole), consoles };
}

const CODE = 'print("hi")\n';

describe('PythonNodeManager', () => {
  it('runs nodes with different names side by side, each with its own output', async () => {
    const { manager, consoles } = setup();
    const output: string[] = [];

    const talker = manager.run('talker', CODE, (chunk) => output.push(`talker: ${chunk}`));
    const listener = manager.run('listener', CODE, (chunk) => output.push(`listener: ${chunk}`));

    expect(consoles).toHaveLength(2);
    expect(consoles[0].line).toContain('/tmp/kairos_nodes/talker.py');
    expect(consoles[1].line).toContain('/tmp/kairos_nodes/listener.py');
    expect(manager.running()).toEqual(['listener', 'talker']);

    consoles[1].emit('b\n');
    consoles[0].emit('a\n');
    expect(output).toEqual(['listener: b\n', 'talker: a\n']);

    consoles[0].finish(0);
    await expect(talker).resolves.toEqual({ exitCode: 0 });
    expect(manager.running()).toEqual(['listener']);

    consoles[1].finish(1);
    await expect(listener).resolves.toEqual({ exitCode: 1 });
    expect(manager.running()).toEqual([]);
  });

  it('refuses to start a node under a name that is already running', async () => {
    const { manager, consoles } = setup();
    void manager.run('talker', CODE, () => {});

    await expect(manager.run('talker', CODE, () => {})).rejects.toThrow(/already running/i);
    expect(consoles).toHaveLength(1);
  });

  it('lets a name be used again once its node has ended', async () => {
    const { manager, consoles } = setup();
    const first = manager.run('talker', CODE, () => {});
    consoles[0].finish(0);
    await first;

    void manager.run('talker', CODE, () => {});

    expect(consoles).toHaveLength(2);
    expect(manager.running()).toEqual(['talker']);
  });

  it('forgets a node whose name or code was refused', async () => {
    const { manager } = setup();

    await expect(manager.run('Bad Name', CODE, () => {})).rejects.toThrow(/node name/i);

    expect(manager.running()).toEqual([]);
  });

  it('stops only the node that is named', async () => {
    const { manager, consoles } = setup();
    void manager.run('talker', CODE, () => {});
    void manager.run('listener', CODE, () => {});

    await manager.stop('listener');

    expect(consoles[0].stop).not.toHaveBeenCalled();
    expect(consoles[1].stop).toHaveBeenCalledTimes(1);
  });

  it('ignores a stop for a node that is not running', async () => {
    const { manager } = setup();
    await expect(manager.stop('nobody')).resolves.toBeUndefined();
  });

  it('stops every running node at once', async () => {
    const { manager, consoles } = setup();
    void manager.run('talker', CODE, () => {});
    void manager.run('listener', CODE, () => {});

    await manager.stopAll();

    expect(consoles[0].stop).toHaveBeenCalledTimes(1);
    expect(consoles[1].stop).toHaveBeenCalledTimes(1);
  });

  it('ends every node for good: interrupts it, then kills it, and leaves one started meanwhile alone', async () => {
    const { manager, consoles } = setup();
    void manager.run('talker', CODE, () => {});

    const ending = manager.endAll();
    void manager.run('late', CODE, () => {});
    await ending;

    expect(consoles[0].stop).toHaveBeenCalledTimes(2);
    expect(consoles[1].stop).not.toHaveBeenCalled();
  });

  it('limits how many nodes run at the same time', async () => {
    const { manager, consoles } = setup();
    for (let i = 0; i < MAX_RUNNING_NODES; i++) void manager.run(`node_${i}`, CODE, () => {});

    await expect(manager.run('one_more', CODE, () => {})).rejects.toThrow(/at most/i);
    expect(consoles).toHaveLength(MAX_RUNNING_NODES);

    consoles[0].finish(0);
    await Promise.resolve();
    await Promise.resolve();
    void manager.run('one_more', CODE, () => {});
    expect(manager.running()).toContain('one_more');
  });
});
