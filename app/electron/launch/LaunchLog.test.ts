import { describe, expect, it, vi } from 'vitest';
import type { CommandRunner, CommandStreamer } from '../container/types';
import { LAUNCH_FILE, LaunchLog, TAIL_LINES } from './LaunchLog';

const COMPOSE_PATH = '/fake/app/docker/docker-compose.yml';
const ENV = { PATH: '/opt/homebrew/bin', DOCKER_HOST: 'unix:///fake/docker.sock' };
const COMPOSE = ['compose', '-f', COMPOSE_PATH];

type Started = {
  args: string[];
  emit: (chunk: string) => void;
  finish: (code: number | null) => void;
  fail: (error: Error) => void;
  killed: boolean;
};

/** A streamer whose commands run until the test finishes them, and a runner that answers with `stdout`. */
function setup(stdout = '') {
  const started: Started[] = [];
  const streamer: CommandStreamer = {
    stream: (command, args, env, onOutput) => {
      expect(command).toBe('docker');
      expect(env).toBe(ENV);
      let finish!: (code: number | null) => void;
      let fail!: (error: Error) => void;
      const exit = new Promise<number | null>((resolve, reject) => {
        finish = resolve;
        fail = reject;
      });
      const entry: Started = { args, emit: onOutput, finish, fail, killed: false };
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
  const runner = {
    run: vi.fn(async (_command: string, _args: string[], env: NodeJS.ProcessEnv) => {
      expect(env).toBe(ENV);
      return { stdout, stderr: '' };
    }),
  } satisfies CommandRunner;
  const log = new LaunchLog({ streamer, runner, composePath: COMPOSE_PATH, env: async () => ENV });
  return { log, started, runner };
}

/** Lets the awaited env and the start of the command settle. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('LaunchLog', () => {
  it('reads the launch file the ROS 2 container runs', async () => {
    const { log, runner } = setup('from launch import LaunchDescription\n');

    await expect(log.readFile()).resolves.toBe('from launch import LaunchDescription\n');

    expect(runner.run).toHaveBeenCalledWith(
      'docker',
      [...COMPOSE, 'exec', '-T', 'ros2', 'cat', LAUNCH_FILE],
      ENV,
      expect.objectContaining({ timeoutMs: expect.any(Number) }),
    );
  });

  describe('lifecycle', () => {
    it("reads the whole log once and keeps only launch's own lines, which say when processes start and end", async () => {
      const { log, started } = setup();

      const lines = log.lifecycle();
      await settle();
      expect(started[0].args).toEqual([...COMPOSE, 'logs', '--no-log-prefix', '--timestamps', '--no-color', 'ros2']);
      started[0].emit(
        '2026-12-10T10:39:43.6Z [INFO] [device_manager-3]: process started with pid [28]\n' +
          '2026-12-10T10:39:44.5Z [device_manager-3] [INFO] [1796899184.5] [device_manager]: sensor added: /sensors/front\n' +
          '2026-12-10T10:51:35.1Z [WARNING] [launch]: user interrupted with ctrl-c (SIGINT)\n',
      );
      started[0].finish(0);

      await expect(lines).resolves.toEqual([
        '2026-12-10T10:39:43.6Z [INFO] [device_manager-3]: process started with pid [28]',
        '2026-12-10T10:51:35.1Z [WARNING] [launch]: user interrupted with ctrl-c (SIGINT)',
      ]);
    });

    it('puts together a line that arrives in two pieces', async () => {
      const { log, started } = setup();

      const lines = log.lifecycle();
      await settle();
      started[0].emit('2026-12-10T10:39:43.6Z [INFO] [graph_insp');
      started[0].emit('ector-4]: process started with pid [29]\n2026-12-10T10:51:41.8Z [ERROR] [graph_inspector-4]: process has died');
      started[0].finish(0);

      await expect(lines).resolves.toEqual([
        '2026-12-10T10:39:43.6Z [INFO] [graph_inspector-4]: process started with pid [29]',
        '2026-12-10T10:51:41.8Z [ERROR] [graph_inspector-4]: process has died',
      ]);
    });

    it('fails when docker could not read the log', async () => {
      const { log, started } = setup();

      const lines = log.lifecycle();
      await settle();
      started[0].emit('no such service: ros2\n');
      started[0].finish(1);

      await expect(lines).rejects.toThrow('no such service: ros2');
    });
  });

  describe('follow', () => {
    it(`passes on the last ${TAIL_LINES} lines of the log, then every new line, as they arrive`, async () => {
      const { log, started } = setup();
      const chunks: string[] = [];

      await log.follow((chunk) => chunks.push(chunk));
      started[0].emit('2026-12-10T10:39:44.5Z [device_manager-3] [INFO] [1.5] [device_manager]: sensor added\n');

      expect(started[0].args).toEqual([
        ...COMPOSE,
        'logs',
        '--follow',
        '--tail',
        String(TAIL_LINES),
        '--no-log-prefix',
        '--timestamps',
        '--no-color',
        'ros2',
      ]);
      expect(chunks).toEqual(['2026-12-10T10:39:44.5Z [device_manager-3] [INFO] [1.5] [device_manager]: sensor added\n']);
    });

    it('starts over when asked again, and the old reader is stopped and silenced', async () => {
      const { log, started } = setup();
      const first: string[] = [];
      const second: string[] = [];

      await log.follow((chunk) => first.push(chunk));
      await log.follow((chunk) => second.push(chunk));
      started[0].emit('late line from the old reader\n');
      started[1].emit('line\n');

      expect(started[0].killed).toBe(true);
      expect(first).toEqual([]);
      expect(second).toEqual(['line\n']);
    });

    it('stops reading on unfollow', async () => {
      const { log, started } = setup();
      const chunks: string[] = [];

      await log.follow((chunk) => chunks.push(chunk));
      log.unfollow();
      started[0].emit('after unfollow\n');

      expect(started[0].killed).toBe(true);
      expect(chunks).toEqual([]);
    });

    it('lets a reader that could not start fail quietly: the next follow starts over', async () => {
      const { log, started } = setup();

      await log.follow(() => {});
      started[0].fail(new Error('docker: command not found'));
      await settle();
      await log.follow(() => {});

      expect(started).toHaveLength(2);
    });
  });
});
