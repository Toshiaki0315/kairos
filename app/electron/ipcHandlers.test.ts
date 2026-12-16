import { describe, expect, it, vi } from 'vitest';
import { IpcChannels } from './ipc';
import { registerIpcHandlers, type IpcBackend, type IpcEvent, type IpcListener } from './ipcHandlers';

/** The handlers over stand-ins that succeed, with what the window was sent. */
function setup() {
  const backend = {
    containerManager: {
      getState: vi.fn(() => 'running' as const),
      start: vi.fn(async () => {}),
      stop: vi.fn(async () => {}),
    },
    containerConsole: {
      run: vi.fn(async (_line: string, onOutput: (chunk: string) => void) => {
        onOutput('out\n');
        return { exitCode: 0 };
      }),
      stop: vi.fn(async () => {}),
    },
    pythonNodes: {
      run: vi.fn(async (_name: string, _code: string, onOutput: (chunk: string) => void) => {
        onOutput('hi\n');
        return { exitCode: 0 };
      }),
      stop: vi.fn(async () => {}),
    },
    launchLog: {
      readFile: vi.fn(async () => 'launch text'),
      lifecycle: vi.fn(async () => ['started']),
      follow: vi.fn(async () => {}),
      unfollow: vi.fn(),
    },
    setupFiles: {
      save: vi.fn(async () => ({ ok: true as const, path: 'setup.json' })),
      open: vi.fn(async () => ({ ok: false as const, canceled: true as const })),
      openDropped: vi.fn(async () => ({ ok: true as const, path: 'dropped.json', text: '{}' })),
      openRecent: vi.fn(async () => ({ ok: true as const, path: 'recent.json', text: '{}' })),
    },
    nodeFiles: {
      save: vi.fn(async () => ({ ok: true as const, path: 'talker.py' })),
      open: vi.fn(async () => ({ ok: false as const, canceled: true as const })),
    },
    trialFiles: { save: vi.fn(async () => ({ ok: true as const, path: 'trial.csv' })) },
    bags: {
      list: vi.fn(async () => []),
      record: vi.fn(async (_note: string, onStarted: () => void) => onStarted()),
      play: vi.fn(async () => {}),
      remove: vi.fn(async () => {}),
    },
    endBag: vi.fn(async () => undefined),
  } satisfies IpcBackend;

  const listeners = new Map<string, IpcListener>();
  registerIpcHandlers((channel, listener) => listeners.set(channel, listener), backend);

  const sent: unknown[][] = [];
  const event: IpcEvent = { sender: { isDestroyed: () => false, send: (...args) => sent.push(args) } };
  /** Calls a channel the way the window would; a handler that throws rejects, as ipcMain.handle makes it. */
  const invoke = async (channel: string, ...args: unknown[]): Promise<unknown> => {
    const listener = listeners.get(channel);
    if (!listener) throw new Error(`no handler for ${channel}`);
    return listener(event, ...args);
  };
  return { backend, invoke, sent, listeners };
}

/** What a window that is not the app's own code could send in place of a string. */
const NOT_STRINGS: unknown[] = [{ toString: () => 'ros2 topic list' }, ['a'], 42, null, undefined];

describe('registerIpcHandlers', () => {
  it('answers every channel the window invokes', () => {
    const { listeners } = setup();
    const pushed: string[] = [
      IpcChannels.containerStateChanged,
      IpcChannels.consoleOutput,
      IpcChannels.consoleEnded,
      IpcChannels.nodeOutput,
      IpcChannels.nodeEnded,
      IpcChannels.launchOutput,
      IpcChannels.setupMenu,
      IpcChannels.bagStarted,
    ];
    const invoked = Object.values(IpcChannels).filter((channel) => !pushed.includes(channel));
    expect([...listeners.keys()].sort()).toEqual([...invoked].sort());
  });

  it('starts and stops the stack, closing a recording before the stop', async () => {
    const { backend, invoke } = setup();

    expect(await invoke(IpcChannels.containerGetState)).toBe('running');
    expect(await invoke(IpcChannels.containerStart)).toEqual({ ok: true });
    expect(await invoke(IpcChannels.containerStop)).toEqual({ ok: true });

    expect(backend.endBag.mock.invocationCallOrder[0]).toBeLessThan(backend.containerManager.stop.mock.invocationCallOrder[0]);
  });

  it('gives a failure as a message', async () => {
    const { backend, invoke } = setup();
    backend.containerManager.start.mockRejectedValue(new Error('colima: not found'));
    backend.bags.list.mockRejectedValue('no volume');

    expect(await invoke(IpcChannels.containerStart)).toEqual({ ok: false, error: 'colima: not found' });
    expect(await invoke(IpcChannels.bagList)).toEqual({ ok: false, error: 'no volume' });
  });

  it('runs a command line and sends its output to the window that asked', async () => {
    const { backend, invoke, sent } = setup();

    expect(await invoke(IpcChannels.consoleRun, 'ros2 topic list')).toEqual({ ok: true, exitCode: 0 });

    expect(backend.containerConsole.run).toHaveBeenCalledWith('ros2 topic list', expect.any(Function));
    expect(sent).toEqual([[IpcChannels.consoleOutput, 'out\n']]);
  });

  it('runs a node and sends its output under its name', async () => {
    const { backend, invoke, sent } = setup();

    expect(await invoke(IpcChannels.nodeRun, 'talker', 'print("hi")')).toEqual({ ok: true, exitCode: 0, lastLine: 'hi' });

    expect(backend.pythonNodes.run).toHaveBeenCalledWith('talker', 'print("hi")', expect.any(Function));
    expect(sent).toEqual([[IpcChannels.nodeOutput, 'talker', 'hi\n']]);
  });

  it('tells with the end of a node what it said last, however its output was cut up', async () => {
    // The window gets the output and the end by different ways, and the end can come first: it
    // then took a line from the middle of a traceback for the reason the node ended.
    const { backend, invoke } = setup();
    vi.mocked(backend.pythonNodes.run).mockImplementation(async (_name, _code, onOutput) => {
      for (const chunk of ['  File "x.py", line 1\n    def broken(:\n', '               ^\nSyntax', 'Error: invalid syntax\n\n']) {
        onOutput(chunk);
      }
      return { exitCode: 1 };
    });

    expect(await invoke(IpcChannels.nodeRun, 'talker', 'def broken(:')).toEqual({
      ok: true,
      exitCode: 1,
      lastLine: 'SyntaxError: invalid syntax',
    });
  });

  it('marks the end of the output of a command and of a node, after all of it and before it answers', async () => {
    // The window waits for the mark, which comes the way the output does: the answer may overtake it.
    const { invoke, sent } = setup();

    await invoke(IpcChannels.consoleRun, 'ros2 topic list', 'token-1');
    await invoke(IpcChannels.nodeRun, 'talker', 'print("hi")', 'token-2');

    expect(sent).toEqual([
      [IpcChannels.consoleOutput, 'out\n'],
      [IpcChannels.consoleEnded, 'token-1'],
      [IpcChannels.nodeOutput, 'talker', 'hi\n'],
      [IpcChannels.nodeEnded, 'token-2'],
    ]);
  });

  it('marks the end also of what it refused to run or could not', async () => {
    const { backend, invoke, sent } = setup();
    vi.mocked(backend.pythonNodes.run).mockRejectedValueOnce(new Error('The code is empty.'));

    expect(await invoke(IpcChannels.consoleRun, 42, 'token-1')).toEqual({ ok: false, error: 'commandLine must be a string' });
    expect(await invoke(IpcChannels.nodeRun, 'talker', ' ', 'token-2')).toEqual({ ok: false, error: 'The code is empty.' });

    expect(sent).toEqual([
      [IpcChannels.consoleEnded, 'token-1'],
      [IpcChannels.nodeEnded, 'token-2'],
    ]);
  });

  it('sends nothing to a window that is gone', async () => {
    const { listeners } = setup();
    const send = vi.fn();
    const gone: IpcEvent = { sender: { isDestroyed: () => true, send } };

    await listeners.get(IpcChannels.consoleRun)?.(gone, 'ls');
    await listeners.get(IpcChannels.bagRecord)?.(gone, 'note');

    expect(send).not.toHaveBeenCalled();
  });

  it('passes strings on as they are', async () => {
    const { backend, invoke, sent } = setup();

    expect(await invoke(IpcChannels.bagRecord, 'first run')).toEqual({ ok: true });
    expect(await invoke(IpcChannels.bagPlay, 'run-1')).toEqual({ ok: true });
    expect(await invoke(IpcChannels.bagRemove, 'run-1')).toEqual({ ok: true });
    await invoke(IpcChannels.nodeStop, 'talker');
    expect(await invoke(IpcChannels.setupSave, '{}')).toEqual({ ok: true, path: 'setup.json' });
    expect(await invoke(IpcChannels.nodeSave, 'talker', 'code')).toEqual({ ok: true, path: 'talker.py' });

    expect(backend.bags.record).toHaveBeenCalledWith('first run', expect.any(Function));
    expect(sent).toEqual([[IpcChannels.bagStarted]]);
    expect(backend.bags.play).toHaveBeenCalledWith('run-1');
    expect(backend.bags.remove).toHaveBeenCalledWith('run-1');
    expect(backend.pythonNodes.stop).toHaveBeenCalledWith('talker');
    expect(backend.setupFiles.save).toHaveBeenCalledWith('{}');
    expect(backend.nodeFiles.save).toHaveBeenCalledWith('talker', 'code');
  });

  // A value that is not a string is refused, not turned into one: String() would run
  // "[object Object]", or whatever the value's own toString() gives.
  describe.each(NOT_STRINGS)('given %j in place of a string', (bad) => {
    it('refuses to run it as a command line', async () => {
      const { backend, invoke } = setup();
      expect(await invoke(IpcChannels.consoleRun, bad)).toEqual({ ok: false, error: 'commandLine must be a string' });
      expect(backend.containerConsole.run).not.toHaveBeenCalled();
    });

    it('refuses to run a node with it as the name or as the code', async () => {
      const { backend, invoke, sent } = setup();
      expect(await invoke(IpcChannels.nodeRun, bad, 'print(1)')).toEqual({ ok: false, error: 'name must be a string' });
      expect(await invoke(IpcChannels.nodeRun, 'talker', bad)).toEqual({ ok: false, error: 'code must be a string' });
      expect(backend.pythonNodes.run).not.toHaveBeenCalled();
      expect(sent).toEqual([]);
    });

    it('refuses to stop a node by it', async () => {
      const { backend, invoke } = setup();
      await expect(invoke(IpcChannels.nodeStop, bad)).rejects.toThrow('name must be a string');
      expect(backend.pythonNodes.stop).not.toHaveBeenCalled();
    });

    it('refuses to record, replay or remove a recording by it', async () => {
      const { backend, invoke } = setup();
      expect(await invoke(IpcChannels.bagRecord, bad)).toEqual({ ok: false, error: 'note must be a string' });
      expect(await invoke(IpcChannels.bagPlay, bad)).toEqual({ ok: false, error: 'id must be a string' });
      expect(await invoke(IpcChannels.bagRemove, bad)).toEqual({ ok: false, error: 'id must be a string' });
      expect(backend.bags.record).not.toHaveBeenCalled();
      expect(backend.bags.play).not.toHaveBeenCalled();
      expect(backend.bags.remove).not.toHaveBeenCalled();
    });

    it('refuses to save it or to open a file by it', async () => {
      const { backend, invoke } = setup();
      expect(await invoke(IpcChannels.setupSave, bad)).toEqual({ ok: false, error: 'text must be a string' });
      expect(await invoke(IpcChannels.trialSave, bad)).toEqual({ ok: false, error: 'csv must be a string' });
      expect(await invoke(IpcChannels.nodeSave, bad, 'code')).toEqual({ ok: false, error: 'name must be a string' });
      expect(await invoke(IpcChannels.nodeSave, 'talker', bad)).toEqual({ ok: false, error: 'code must be a string' });
      expect(await invoke(IpcChannels.setupOpenDropped, bad)).toEqual({ ok: false, error: 'path must be a string' });
      expect(await invoke(IpcChannels.setupOpenRecent, bad)).toEqual({ ok: false, error: 'path must be a string' });
      expect(backend.setupFiles.save).not.toHaveBeenCalled();
      expect(backend.trialFiles.save).not.toHaveBeenCalled();
      expect(backend.nodeFiles.save).not.toHaveBeenCalled();
      expect(backend.setupFiles.openDropped).not.toHaveBeenCalled();
      expect(backend.setupFiles.openRecent).not.toHaveBeenCalled();
    });
  });
});
