import { describe, it, expect, vi } from 'vitest';
import { ContainerManager } from './ContainerManager';
import type { CommandRunner, CommandResult, ContainerState } from './types';

const HOME = '/fake/home';
const COMPOSE_PATH = '/fake/app/docker/docker-compose.yml';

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

function createManager(runner: CommandRunner) {
  return new ContainerManager({
    runner,
    composePath: COMPOSE_PATH,
    homeDir: HOME,
    baseEnv: { PATH: '/usr/bin:/bin' },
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
    const { runner, lines } = createRunner(['colima status']);
    const manager = createManager(runner);

    await manager.start();

    expect(lines()).toEqual([
      'which colima',
      'which docker',
      'colima status',
      'colima start --vm-type vz --cpu 2 --memory 4',
      `docker compose -f ${COMPOSE_PATH} up -d --build`,
    ]);
    expect(manager.getState()).toBe('running');
  });

  it('skips colima start when Colima is already running', async () => {
    const { runner, lines } = createRunner();
    const manager = createManager(runner);

    await manager.start();

    expect(lines()).not.toContain('colima start --vm-type vz --cpu 2 --memory 4');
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

  it('starts in the idle state', () => {
    const { runner } = createRunner();
    expect(createManager(runner).getState()).toBe('idle');
  });
});
