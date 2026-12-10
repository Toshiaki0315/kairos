import { describe, expect, it } from 'vitest';
import {
  appendChunk,
  emptyLog,
  filterEntries,
  launchProcesses,
  mergeLifecycle,
  parseLine,
} from './launchLog';

const T = '2026-12-10T10:39:43.639575041Z';

describe('parseLine', () => {
  it("reads a line launch writes about a process", () => {
    expect(parseLine(`${T} [INFO] [device_manager-3]: process started with pid [28]`)).toMatchObject({
      time: T,
      process: 'device_manager-3',
      fromLaunch: true,
      level: 'INFO',
      logger: null,
      message: 'process started with pid [28]',
    });
  });

  it('reads WARNING, which launch writes, as WARN, which nodes write', () => {
    expect(parseLine(`${T} [WARNING] [launch]: user interrupted with ctrl-c (SIGINT)`)).toMatchObject({
      process: 'launch',
      fromLaunch: true,
      level: 'WARN',
      message: 'user interrupted with ctrl-c (SIGINT)',
    });
  });

  it('reads a ROS log line a process printed: its level, the node that logged it and the message', () => {
    expect(
      parseLine(`${T} [device_manager-3] [INFO] [1796899184.549639252] [device_manager]: sensor added: /sensors/front`),
    ).toMatchObject({
      time: T,
      process: 'device_manager-3',
      fromLaunch: false,
      level: 'INFO',
      logger: 'device_manager',
      message: 'sensor added: /sensors/front',
    });
  });

  it('keeps other output of a process as it is, without a level', () => {
    expect(parseLine(`${T} [rosbridge_websocket-1] Traceback (most recent call last):`)).toMatchObject({
      process: 'rosbridge_websocket-1',
      fromLaunch: false,
      level: null,
      logger: null,
      message: 'Traceback (most recent call last):',
    });
  });

  it('keeps a line it cannot read at all', () => {
    expect(parseLine('something else')).toMatchObject({ time: '', process: null, level: null, message: 'something else' });
  });
});

describe('launchProcesses', () => {
  const run1 = [
    `2026-12-10T10:39:43.3Z [INFO] [launch]: All log files can be found below /root/.ros/log/a`,
    `2026-12-10T10:39:43.6Z [INFO] [rosbridge_websocket-1]: process started with pid [26]`,
    `2026-12-10T10:39:43.7Z [INFO] [graph_inspector-4]: process started with pid [29]`,
  ];

  it('lists the processes launch started, with their pid, in the order they started', () => {
    expect(launchProcesses(run1)).toEqual({
      launchedAt: '2026-12-10T10:39:43.3Z',
      processes: [
        { name: 'rosbridge_websocket-1', pid: 26, state: 'running', startedAt: '2026-12-10T10:39:43.6Z', endedAt: null, exitCode: null },
        { name: 'graph_inspector-4', pid: 29, state: 'running', startedAt: '2026-12-10T10:39:43.7Z', endedAt: null, exitCode: null },
      ],
    });
  });

  it('marks a process that ended cleanly and one that died, with its exit code', () => {
    const { processes } = launchProcesses([
      ...run1,
      `2026-12-10T10:51:35.4Z [INFO] [rosbridge_websocket-1]: process has finished cleanly [pid 26]`,
      `2026-12-10T10:51:41.8Z [ERROR] [graph_inspector-4]: process has died [pid 29, exit code -9, cmd '/x --ros-args'].`,
    ]);

    expect(processes).toEqual([
      expect.objectContaining({ name: 'rosbridge_websocket-1', state: 'finished', endedAt: '2026-12-10T10:51:35.4Z', exitCode: 0 }),
      expect.objectContaining({ name: 'graph_inspector-4', state: 'died', endedAt: '2026-12-10T10:51:41.8Z', exitCode: -9 }),
    ]);
  });

  it('shows only the latest launch when the stack was restarted in the same container', () => {
    const { launchedAt, processes } = launchProcesses([
      ...run1,
      `2026-12-10T10:51:35.4Z [INFO] [rosbridge_websocket-1]: process has finished cleanly [pid 26]`,
      `2026-12-10T10:51:36.0Z [INFO] [launch]: All log files can be found below /root/.ros/log/b`,
      `2026-12-10T10:51:36.2Z [INFO] [rosbridge_websocket-1]: process started with pid [31]`,
    ]);

    expect(launchedAt).toBe('2026-12-10T10:51:36.0Z');
    expect(processes).toEqual([expect.objectContaining({ name: 'rosbridge_websocket-1', pid: 31, state: 'running' })]);
  });

  it('knows nothing before it has seen any line', () => {
    expect(launchProcesses([])).toEqual({ launchedAt: null, processes: [] });
  });
});

describe('mergeLifecycle', () => {
  it("adds launch's own lines that are new, keeping their order, and ignores everything else", () => {
    const known = [`${T} [INFO] [a-1]: process started with pid [1]`];
    const merged = mergeLifecycle(known, [
      `${T} [INFO] [a-1]: process started with pid [1]`,
      `${T} [a-1] [INFO] [1.0] [a]: hello`,
      `2026-12-10T11:00:00Z [ERROR] [a-1]: process has died [pid 1, exit code 1, cmd 'a'].`,
    ]);

    expect(merged).toEqual([
      `${T} [INFO] [a-1]: process started with pid [1]`,
      `2026-12-10T11:00:00Z [ERROR] [a-1]: process has died [pid 1, exit code 1, cmd 'a'].`,
    ]);
  });

  it('returns the same list when nothing is new, so nothing redraws', () => {
    const known = [`${T} [INFO] [a-1]: process started with pid [1]`];

    expect(mergeLifecycle(known, [`${T} [a-1] [INFO] [1.0] [a]: hello`])).toBe(known);
  });
});

describe('appendChunk', () => {
  it('turns complete lines into entries and keeps an unfinished line for the next chunk', () => {
    let log = appendChunk(emptyLog, `${T} [a-1] [INFO] [1.0] [a]: one\n${T} [a-1] [INFO] [1.0] [a]: t`, 1000);
    expect(log.entries.map((e) => e.message)).toEqual(['one']);
    expect(log.newLines).toEqual([`${T} [a-1] [INFO] [1.0] [a]: one`]);

    log = appendChunk(log, 'wo\n', 1000);
    expect(log.entries.map((e) => e.message)).toEqual(['one', 'two']);
    expect(log.newLines).toEqual([`${T} [a-1] [INFO] [1.0] [a]: two`]);
  });

  it('keeps only the last lines, each with its own key', () => {
    let log = emptyLog;
    for (const n of [1, 2, 3, 4]) log = appendChunk(log, `${T} [a-1] [INFO] [1.0] [a]: ${n}\n`, 3);

    expect(log.entries.map((e) => e.message)).toEqual(['2', '3', '4']);
    expect(new Set(log.entries.map((e) => e.id)).size).toBe(3);
  });
});

describe('filterEntries', () => {
  const entries = appendChunk(
    emptyLog,
    [
      `${T} [INFO] [device_manager-3]: process started with pid [28]`,
      `${T} [device_manager-3] [INFO] [1.0] [device_manager]: sensor added`,
      `${T} [device_manager-3] [WARN] [1.0] [servos.arm]: angle out of range`,
      `${T} [rosbridge_websocket-1] [INFO] [1.0] [rosbridge_websocket]: Client connected. 1 clients total.`,
      `${T} [rosbridge_websocket-1] [ERROR] [1.0] [rosbridge_websocket]: failed`,
      `${T} [rosbridge_websocket-1] plain output`,
      '',
    ].join('\n'),
    1000,
  ).entries;

  const messages = (filter: Parameters<typeof filterEntries>[1]) => filterEntries(entries, filter).map((e) => e.message);

  it('shows everything by default', () => {
    expect(messages({ process: null, minLevel: null })).toHaveLength(6);
  });

  it("shows one process, launch's lines about it included", () => {
    expect(messages({ process: 'device_manager-3', minLevel: null })).toEqual([
      'process started with pid [28]',
      'sensor added',
      'angle out of range',
    ]);
  });

  it('shows warnings and worse; output without a level counts as INFO', () => {
    expect(messages({ process: null, minLevel: 'WARN' })).toEqual(['angle out of range', 'failed']);
    expect(messages({ process: 'rosbridge_websocket-1', minLevel: 'INFO' })).toEqual([
      'Client connected. 1 clients total.',
      'failed',
      'plain output',
    ]);
  });
});
