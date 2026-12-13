import { describe, it, expect, vi } from 'vitest';
import { ContainerConsole, PID_WAIT_MS } from './ContainerConsole';
import type { CommandRunner, CommandStreamer } from '../container/types';

const COMPOSE_PATH = '/fake/app/docker/docker-compose.yml';
const ENV = { PATH: '/opt/homebrew/bin', DOCKER_HOST: 'unix:///fake/docker.sock' };
const PID_LINE = '__KAIROS_CONSOLE_PID__321\n';

type Started = {
  command: string;
  args: string[];
  env: NodeJS.ProcessEnv;
  emit: (chunk: string) => void;
  finish: (code: number | null) => void;
  fail: (error: Error) => void;
  killed: boolean;
};

/** A streamer whose commands run until the test finishes them, and a runner that records its calls. */
function setup(failing: string[] = []) {
  const started: Started[] = [];
  const streamer: CommandStreamer = {
    stream: (command, args, env, onOutput) => {
      let finish!: (code: number | null) => void;
      let fail!: (error: Error) => void;
      const exit = new Promise<number | null>((resolve, reject) => {
        finish = resolve;
        fail = reject;
      });
      const entry: Started = { command, args, env, emit: onOutput, finish, fail, killed: false };
      started.push(entry);
      return {
        exit,
        kill: () => {
          entry.killed = true;
          finish(null);
        },
      };
    },
  };
  const ran: string[] = [];
  const runner: CommandRunner = {
    run: vi.fn(async (command: string, args: string[], env: NodeJS.ProcessEnv) => {
      const line = [command, ...args].join(' ');
      ran.push(line);
      expect(env).toBe(ENV);
      if (failing.includes(line)) throw new Error(`Command failed: ${line}`);
      return { stdout: '', stderr: '' };
    }),
  };
  const console = new ContainerConsole({ streamer, runner, composePath: COMPOSE_PATH, env: async () => ENV });
  return { console, started, ran };
}

/** Lets the awaited env and the start of the command settle. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const KILL = (signal: string) => `docker compose -f ${COMPOSE_PATH} exec -T ros2 kill -${signal} -- -321`;

describe('ContainerConsole', () => {
  it('runs the command line with bash inside the ROS 2 container, with the ROS 2 environment loaded', async () => {
    const { console, started } = setup();

    void console.run('ros2 topic list | head -3', () => {});
    await settle();

    expect(started).toHaveLength(1);
    expect(started[0].command).toBe('docker');
    expect(started[0].env).toBe(ENV);
    expect(started[0].args.slice(0, 8)).toEqual(['compose', '-f', COMPOSE_PATH, 'exec', '-T', '-e', 'PYTHONUNBUFFERED=1', 'ros2']);
    expect(started[0].args.slice(8, 13)).toEqual(['/kairos_entrypoint.sh', 'setsid', '-w', 'bash', '-c']);
    // The command line travels as one argument, so the Mac never interprets it.
    expect(started[0].args.at(-1)).toBe('ros2 topic list | head -3');
  });

  it('passes output on as it arrives, without the line that carries the process id', async () => {
    const { console, started } = setup();
    const chunks: string[] = [];

    const result = console.run('ros2 topic list', (chunk) => chunks.push(chunk));
    await settle();
    started[0].emit(`${PID_LINE}/emergency_stop\n`);
    started[0].emit('/motors/main/cmd_vel\n');
    expect(chunks).toEqual(['/emergency_stop\n', '/motors/main/cmd_vel\n']);

    started[0].finish(0);
    await expect(result).resolves.toEqual({ exitCode: 0 });
  });

  it('finds the process id line even when it arrives in pieces', async () => {
    const { console, started } = setup();
    const chunks: string[] = [];

    void console.run('echo hi', (chunk) => chunks.push(chunk));
    await settle();
    started[0].emit('__KAIROS_CONSOLE_');
    started[0].emit('PID__321\nhi\n');

    expect(chunks).toEqual(['hi\n']);
  });

  it('shows output that does not start with a process id, such as an error from docker', async () => {
    const { console, started } = setup();
    const chunks: string[] = [];

    const result = console.run('ros2 topic list', (chunk) => chunks.push(chunk));
    await settle();
    started[0].emit('service "ros2" is not running\n');
    started[0].finish(1);

    await expect(result).resolves.toEqual({ exitCode: 1 });
    expect(chunks.join('')).toBe('service "ros2" is not running\n');
  });

  it('shows a first line that never ended once the command ends', async () => {
    const { console, started } = setup();
    const chunks: string[] = [];

    const result = console.run('printf hi', (chunk) => chunks.push(chunk));
    await settle();
    started[0].emit('no newline');
    started[0].finish(0);
    await result;

    expect(chunks.join('')).toBe('no newline');
  });

  it('reports the exit code of a failed command', async () => {
    const { console, started } = setup();

    const result = console.run('false', () => {});
    await settle();
    started[0].finish(1);

    await expect(result).resolves.toEqual({ exitCode: 1 });
  });

  it('rejects an empty command line', async () => {
    const { console, started } = setup();

    await expect(console.run('   ', () => {})).rejects.toThrow(/empty/i);
    expect(started).toHaveLength(0);
  });

  it('runs one command at a time', async () => {
    const { console, started } = setup();
    void console.run('ros2 topic echo /a', () => {});
    await settle();

    await expect(console.run('ros2 topic list', () => {})).rejects.toThrow(/already running/i);
    expect(started).toHaveLength(1);
  });

  it('accepts the next command once the first has ended', async () => {
    const { console, started } = setup();
    const first = console.run('true', () => {});
    await settle();
    started[0].finish(0);
    await first;

    void console.run('true', () => {});
    await settle();

    expect(started).toHaveLength(2);
    expect(console.isRunning()).toBe(true);
  });

  it('is free again after a command that could not be started', async () => {
    const { console, started } = setup();
    const first = console.run('true', () => {});
    await settle();
    started[0].fail(new Error('spawn docker ENOENT'));

    await expect(first).rejects.toThrow(/ENOENT/);
    expect(console.isRunning()).toBe(false);
  });

  describe('end', () => {
    it('interrupts the command, then kills what is still there', async () => {
      const { console, started, ran } = setup();
      void console.run('sleep 1000', () => {});
      await settle();
      started[0].emit(PID_LINE);

      await console.end();

      expect(ran).toEqual([KILL('INT'), KILL('KILL')]);
      expect(started[0].killed).toBe(true);
    });

    it('leaves alone a command that was started after the one it was to end had ended', async () => {
      const { console, started, ran } = setup();
      const first = console.run('pgrep ros2', () => {});
      await settle();

      // Asked while the process id is awaited, as when the window is reloaded right after a start.
      const ending = console.end();
      started[0].finish(0);
      await first;
      void console.run('ros2 node list', () => {});
      await settle();
      started[1].emit(PID_LINE);
      await ending;

      expect(ran).toEqual([]);
      expect(started[1].killed).toBe(false);
    });

    it('does nothing when no command is running', async () => {
      const { console, ran } = setup();
      await console.end();
      expect(ran).toEqual([]);
    });
  });

  describe('stop', () => {
    it('interrupts the whole process group inside the container, like Ctrl+C', async () => {
      const { console, started, ran } = setup();
      void console.run('ros2 topic echo /a', () => {});
      await settle();
      started[0].emit(PID_LINE);

      await console.stop();

      expect(ran).toEqual([KILL('INT')]);
      expect(started[0].killed).toBe(false);
    });

    it('kills the process group when asked a second time', async () => {
      const { console, started, ran } = setup();
      void console.run('sleep 1000', () => {});
      await settle();
      started[0].emit(PID_LINE);

      await console.stop();
      await console.stop();

      expect(ran).toEqual([KILL('INT'), KILL('KILL')]);
      expect(started[0].killed).toBe(true);
    });

    it('interrupts again, not kills, for a later command', async () => {
      const { console, started, ran } = setup();
      const first = console.run('sleep 1000', () => {});
      await settle();
      started[0].emit(PID_LINE);
      await console.stop();
      started[0].finish(130);
      await first;

      void console.run('sleep 1000', () => {});
      await settle();
      started[1].emit(PID_LINE);
      await console.stop();

      expect(ran).toEqual([KILL('INT'), KILL('INT')]);
    });

    it('waits for the process id of a command that was only just started, so it ends in the container too', async () => {
      const { console, started, ran } = setup();
      void console.run('ros2 topic echo /a', () => {});
      await settle();

      const stopping = console.stop();
      await settle();
      expect(started[0].killed).toBe(false);
      started[0].emit(PID_LINE);
      await stopping;

      expect(ran).toEqual([KILL('INT')]);
      expect(started[0].killed).toBe(false);
    });

    it('kills the docker client when the process id does not come in time', async () => {
      const { console, started, ran } = setup();
      void console.run('ros2 topic echo /a', () => {});
      await settle();

      vi.useFakeTimers();
      try {
        const stopping = console.stop();
        await vi.advanceTimersByTimeAsync(PID_WAIT_MS);
        await stopping;
      } finally {
        vi.useRealTimers();
      }

      expect(ran).toEqual([]);
      expect(started[0].killed).toBe(true);
    });

    it('kills the docker client at once when the command began without a process id', async () => {
      const { console, started, ran } = setup();
      void console.run('ros2 topic echo /a', () => {});
      await settle();
      started[0].emit('service "ros2" is not running\n');

      await console.stop();

      expect(ran).toEqual([]);
      expect(started[0].killed).toBe(true);
    });

    it('kills the docker client when the signal cannot be delivered', async () => {
      const { console, started } = setup([KILL('INT')]);
      void console.run('ros2 topic echo /a', () => {});
      await settle();
      started[0].emit(PID_LINE);

      await expect(console.stop()).resolves.toBeUndefined();

      expect(started[0].killed).toBe(true);
    });

    it('does nothing when no command is running', async () => {
      const { console, ran } = setup();

      await expect(console.stop()).resolves.toBeUndefined();
      expect(ran).toEqual([]);
    });
  });
});
