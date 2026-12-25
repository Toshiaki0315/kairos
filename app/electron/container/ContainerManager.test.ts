import { describe, it, expect, vi } from 'vitest';
import { ContainerManager } from './ContainerManager';
import type { CommandRunner, CommandResult, ContainerState } from './types';

const HOME = '/fake/home';
const COMPOSE_PATH = '/fake/app/docker/docker-compose.yml';

/** What `colima list --json` prints: a line for each profile. */
const STOPPED = '{"name":"default","status":"Stopped","arch":"aarch64","cpus":4,"memory":8589934592}\n';
const CREATE = 'colima start --vm-type vz --cpu 2 --memory 4';

type Call = { command: string; args: string[]; env: NodeJS.ProcessEnv };

/**
 * Builds a mock runner; commands listed in `failing` reject like a non-zero exit,
 * and `stdout` maps a command line to its output.
 */
function createRunner(failing: string[] = [], stdout: Record<string, string> = {}) {
  const calls: Call[] = [];
  const runner: CommandRunner = {
    run: vi.fn(async (command: string, args: string[], env: NodeJS.ProcessEnv): Promise<CommandResult> => {
      calls.push({ command, args, env });
      const line = [command, ...args].join(' ');
      if (failing.includes(line)) {
        throw new Error(`Command failed: ${line}`);
      }
      return { stdout: stdout[line] ?? '', stderr: '' };
    }),
  };
  const lines = () => calls.map((c) => [c.command, ...c.args].join(' '));
  return { runner, calls, lines };
}

function createManager(runner: CommandRunner, resolveShellPath: () => Promise<string | undefined> = async () => undefined) {
  return new ContainerManager({
    runner,
    composePath: COMPOSE_PATH,
    homeDir: HOME,
    baseEnv: { PATH: '/usr/bin:/bin' },
    resolveShellPath,
  });
}

describe('ContainerManager', () => {
  it('adds Homebrew to PATH and points DOCKER_HOST at the Colima socket for every command', async () => {
    const { runner, calls } = createRunner();
    await createManager(runner).start();

    expect(calls.length).toBeGreaterThan(0);
    for (const { env } of calls) {
      expect(env.PATH?.split(':')).toContain('/opt/homebrew/bin');
      expect(env.PATH).toBe('/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin');
      expect(env.DOCKER_HOST).toBe(`unix://${HOME}/.colima/default/docker.sock`);
    }
  });

  describe('login shell PATH', () => {
    it('adds the login shell PATH after Homebrew without duplicates', async () => {
      const { runner, calls } = createRunner();
      await createManager(runner, async () => `${HOME}/.rd/bin:/usr/bin:/opt/homebrew/bin`).start();

      for (const { env } of calls) {
        expect(env.PATH).toBe(`/opt/homebrew/bin:/usr/local/bin:${HOME}/.rd/bin:/usr/bin:/bin`);
      }
    });

    it('resolves the login shell PATH only once', async () => {
      const { runner } = createRunner();
      const resolveShellPath = vi.fn(async () => '/custom/bin');
      const manager = createManager(runner, resolveShellPath);

      await manager.refresh();
      await manager.start();
      await manager.stop();

      expect(resolveShellPath).toHaveBeenCalledTimes(1);
    });

    it('asks the user shell for PATH by default', async () => {
      const calls: string[][] = [];
      const runner: CommandRunner = {
        run: vi.fn(async (command: string, args: string[], env: NodeJS.ProcessEnv) => {
          calls.push([command, ...args, env.PATH ?? '']);
          const stdout = command === '/bin/fish' ? '__KAIROS_PATH_START__/shell/bin__KAIROS_PATH_END__' : '';
          return { stdout, stderr: '' };
        }),
      };
      const manager = new ContainerManager({
        runner,
        composePath: COMPOSE_PATH,
        homeDir: HOME,
        baseEnv: { PATH: '/usr/bin:/bin', SHELL: '/bin/fish' },
      });

      await manager.ensureColimaInstalled();

      expect(calls[0].slice(0, 2)).toEqual(['/bin/fish', '-ilc']);
      expect(calls[1]).toEqual(['which', 'colima', '/opt/homebrew/bin:/usr/local/bin:/shell/bin:/usr/bin:/bin']);
    });
  });

  it('reports false from ensureColimaInstalled when colima is missing', async () => {
    const { runner } = createRunner(['which colima']);
    await expect(createManager(runner).ensureColimaInstalled()).resolves.toBe(false);
  });

  it('reports false from ensureColimaInstalled when docker is missing', async () => {
    const { runner } = createRunner(['which docker']);
    await expect(createManager(runner).ensureColimaInstalled()).resolves.toBe(false);
  });

  it('moves to error with a Homebrew install hint when colima is not installed', async () => {
    const { runner, lines } = createRunner(['which colima']);
    const manager = createManager(runner);

    await expect(manager.start()).rejects.toThrow(/brew install colima/);
    expect(manager.getState()).toBe('error');
    expect(lines()).not.toContain('colima status');
  });

  it('starts Colima before docker compose when Colima is stopped', async () => {
    const { runner, lines } = createRunner(['colima status'], { 'colima list --json': STOPPED });
    const manager = createManager(runner);

    await manager.start();

    expect(lines()).toEqual([
      'which colima',
      'which docker',
      'colima status',
      'colima list --json',
      'colima start',
      `docker compose -f ${COMPOSE_PATH} up -d --build`,
    ]);
    expect(manager.getState()).toBe('running');
  });

  // Colima writes the size it is given into the settings of the VM.
  it.each([
    ['there is no VM at all', ''],
    ['only another profile has one', '{"name":"work","status":"Stopped"}\n'],
  ])('gives a size only to a new VM: when %s', async (_label, listed) => {
    const { runner, lines } = createRunner(['colima status'], { 'colima list --json': listed });

    await createManager(runner).start();

    expect(lines().filter((line) => line.startsWith('colima start'))).toEqual([CREATE]);
  });

  it.each([
    ['it stands among others', { 'colima list --json': `{"name":"work","status":"Running"}\n${STOPPED}` }, []],
    ['it cannot be told whether there is one', {}, ['colima list --json']],
    ['the list cannot be read', { 'colima list --json': 'PROFILE STATUS\ndefault Stopped' }, []],
  ])('leaves the size of the VM alone when %s', async (_label, stdout, failing) => {
    const { runner, lines } = createRunner(['colima status', ...failing], stdout);

    await createManager(runner).start();

    expect(lines().filter((line) => line.startsWith('colima start'))).toEqual(['colima start']);
  });

  it('skips colima start when Colima is already running', async () => {
    const { runner, lines } = createRunner();
    const manager = createManager(runner);

    await manager.start();

    expect(lines().filter((line) => line.startsWith('colima start'))).toEqual([]);
    expect(lines().at(-1)).toBe(`docker compose -f ${COMPOSE_PATH} up -d --build`);
    expect(manager.getState()).toBe('running');
  });

  it('notifies listeners of every state transition during start', async () => {
    const { runner } = createRunner(['colima status']);
    const manager = createManager(runner);
    const states: ContainerState[] = [];
    manager.onStateChange((s) => states.push(s));

    await manager.start();

    expect(states).toEqual(['checking', 'starting_colima', 'starting_ros2', 'running']);
  });

  it('stops listening after unsubscribe', async () => {
    const { runner } = createRunner();
    const manager = createManager(runner);
    const listener = vi.fn();
    const unsubscribe = manager.onStateChange(listener);

    unsubscribe();
    await manager.start();

    expect(listener).not.toHaveBeenCalled();
  });

  it('moves to error and rethrows when docker compose up fails', async () => {
    const { runner } = createRunner([`docker compose -f ${COMPOSE_PATH} up -d --build`]);
    const manager = createManager(runner);

    await expect(manager.start()).rejects.toThrow(/docker compose/);
    expect(manager.getState()).toBe('error');
  });

  it('runs docker compose down on stop and returns to idle without stopping Colima', async () => {
    const { runner, lines } = createRunner();
    const manager = createManager(runner);
    await manager.start();
    const states: ContainerState[] = [];
    manager.onStateChange((s) => states.push(s));

    await manager.stop();

    expect(lines().at(-1)).toBe(`docker compose -f ${COMPOSE_PATH} down`);
    expect(lines()).not.toContain('colima stop');
    expect(states).toEqual(['stopping', 'idle']);
    expect(manager.getState()).toBe('idle');
  });

  it('moves to error when docker compose down fails', async () => {
    const { runner } = createRunner([`docker compose -f ${COMPOSE_PATH} down`]);
    const manager = createManager(runner);

    await expect(manager.stop()).rejects.toThrow();
    expect(manager.getState()).toBe('error');
  });

  describe('Colima started by the app', () => {
    const DOWN = `docker compose -f ${COMPOSE_PATH} down`;

    it('remembers that it started Colima', async () => {
      const { runner } = createRunner(['colima status']);
      const manager = createManager(runner);
      expect(manager.didStartColima()).toBe(false);

      await manager.start();

      expect(manager.didStartColima()).toBe(true);
    });

    it('does not claim a Colima that was already running', async () => {
      const { runner } = createRunner();
      const manager = createManager(runner);

      await manager.start();

      expect(manager.didStartColima()).toBe(false);
    });

    it('does not claim Colima when colima start fails', async () => {
      const { runner } = createRunner(['colima status', CREATE]);
      const manager = createManager(runner);

      await expect(manager.start()).rejects.toThrow();

      expect(manager.didStartColima()).toBe(false);
    });

    it('keeps the claim when only the ROS 2 stack is stopped', async () => {
      const { runner } = createRunner(['colima status']);
      const manager = createManager(runner);
      await manager.start();

      await manager.stop();

      expect(manager.didStartColima()).toBe(true);
    });

    it('stops Colima and forgets that it started it', async () => {
      const { runner, lines } = createRunner(['colima status']);
      const manager = createManager(runner);
      await manager.start();
      await manager.stop();
      const states: ContainerState[] = [];
      manager.onStateChange((s) => states.push(s));

      await manager.stopColima();

      expect(lines().slice(-2)).toEqual([DOWN, 'colima stop']);
      expect(states).toEqual(['stopping', 'idle']);
      expect(manager.didStartColima()).toBe(false);
    });

    it('moves to error when colima stop fails', async () => {
      const { runner } = createRunner(['colima stop']);
      const manager = createManager(runner);

      await expect(manager.stopColima()).rejects.toThrow(/colima stop/);
      expect(manager.getState()).toBe('error');
    });
  });

  describe('otherRunningContainers', () => {
    const ALL = 'docker ps --format {{.Names}}';
    const OWN = `docker compose -f ${COMPOSE_PATH} ps --format {{.Name}}`;

    it('lists running containers that do not belong to the ROS 2 stack', async () => {
      const { runner } = createRunner([], { [ALL]: 'kairos-ros2-1\npostgres\n\nredis\n', [OWN]: 'kairos-ros2-1\n' });

      await expect(createManager(runner).otherRunningContainers()).resolves.toEqual(['postgres', 'redis']);
    });

    it('lists nothing when only the ROS 2 stack is running', async () => {
      const { runner } = createRunner([], { [ALL]: 'kairos-ros2-1\n', [OWN]: 'kairos-ros2-1\n' });

      await expect(createManager(runner).otherRunningContainers()).resolves.toEqual([]);
    });

    it('lists nothing when Docker cannot be reached', async () => {
      const { runner } = createRunner([ALL]);

      await expect(createManager(runner).otherRunningContainers()).resolves.toEqual([]);
    });
  });

  describe('refresh', () => {
    const PS = `docker compose -f ${COMPOSE_PATH} ps --status running --quiet`;

    it('detects a ROS 2 stack that is already running', async () => {
      const { runner, calls } = createRunner([], { [PS]: 'abc123\n' });
      const manager = createManager(runner);
      const states: ContainerState[] = [];
      manager.onStateChange((s) => states.push(s));

      await expect(manager.refresh()).resolves.toBe('running');

      expect(states).toEqual(['running']);
      expect(calls[0].env.DOCKER_HOST).toBe(`unix://${HOME}/.colima/default/docker.sock`);
    });

    it('reports idle when no container is running', async () => {
      const { runner } = createRunner([], { [PS]: '\n' });
      const manager = createManager(runner);
      const listener = vi.fn();
      manager.onStateChange(listener);

      await expect(manager.refresh()).resolves.toBe('idle');
      expect(listener).not.toHaveBeenCalled();
    });

    it('reports idle without throwing when Colima is not running', async () => {
      const { runner } = createRunner([PS]);
      await expect(createManager(runner).refresh()).resolves.toBe('idle');
    });

    it('notices that a running stack was stopped outside the app', async () => {
      const { runner } = createRunner();
      const manager = createManager(runner);
      await manager.start();

      await expect(manager.refresh()).resolves.toBe('idle');
    });
  });

  it('hands out the command environment for other docker commands', async () => {
    const { runner } = createRunner();
    const manager = createManager(runner, async () => '/custom/bin');

    await expect(manager.commandEnv()).resolves.toEqual({
      PATH: '/opt/homebrew/bin:/usr/local/bin:/custom/bin:/usr/bin:/bin',
      DOCKER_HOST: `unix://${HOME}/.colima/default/docker.sock`,
    });
  });

  it('starts in the idle state', () => {
    const { runner } = createRunner();
    expect(createManager(runner).getState()).toBe('idle');
  });
});
