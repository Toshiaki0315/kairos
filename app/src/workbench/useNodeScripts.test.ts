// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NodeRunnerApi } from '../../electron/ipc';
import { codeMark, updateScript } from './nodeScripts';
import { STARTER_CODE } from './nodeTemplates';
import { fakeNodeRunner } from './testing/fakeNodeRunner';
import type { NodeEnd } from './TrialRunner';
import { useNodeScripts, type ClaimedNode } from './useNodeScripts';

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
});
afterEach(() => void vi.useRealTimers());

function setup() {
  const runner = fakeNodeRunner();
  const { result } = renderHook(() => useNodeScripts(runner.api));
  let node!: ClaimedNode;
  act(() => void (node = result.current.claim(result.current.scripts[0].id)!));
  return { ...runner, result, node };
}

describe('a node claimed for a trial', () => {
  it('goes by its name and the mark of its code, and is the claimed one until it is released', () => {
    const { result, node } = setup();

    expect(node).toMatchObject({ name: 'my_node', label: `my_node（コード ${codeMark(STARTER_CODE)}）` });
    expect(result.current.claimedId).toBe(result.current.scripts[0].id);
    act(() => node.release());
    expect(result.current.claimedId).toBeNull();
  });

  it('runs the code it had when it was claimed, and tells how it ended and what it said last', async () => {
    const { api, result, node, emit, finish } = setup();
    act(() => result.current.change((scripts) => updateScript(scripts, scripts[0].id, { code: 'print(2)' })));
    let end: NodeEnd | undefined;
    act(() => void node.start().then((ended) => (end = ended)));
    expect(api.run).toHaveBeenCalledExactlyOnceWith('my_node', STARTER_CODE);

    emit('my_node', 'Traceback\nValueError: ');
    emit('my_node', 'boom\n\n');
    await finish('my_node', { ok: true, exitCode: 1 });

    expect(end).toEqual({ outcome: { ok: true, exitCode: 1 }, lastLine: 'ValueError: boom' });
    expect(result.current.runs[result.current.scripts[0].id].output).toContain('[終了コード 1]');
  });

  it('goes by what the end itself says the node said last, when its output is not all there yet', async () => {
    const { result, node, emit, finish } = setup();
    let end: NodeEnd | undefined;
    act(() => void node.start().then((ended) => (end = ended)));

    emit('my_node', '  File "x.py", line 1\n    def broken(:\n');
    await finish('my_node', { ok: true, exitCode: 1, lastLine: 'SyntaxError: invalid syntax' });
    emit('my_node', '               ^\nSyntaxError: invalid syntax\n');

    expect(end?.lastLine).toBe('SyntaxError: invalid syntax');
    expect(result.current.runs[result.current.scripts[0].id].output).toContain('[終了コード 1]');
  });

  it('is stopped only once it has really ended', async () => {
    const { api, node, finish } = setup();
    act(() => void node.start());
    const gone = vi.fn();

    await act(async () => void node.stop().then(gone));
    await act(() => vi.advanceTimersByTimeAsync(2900));
    expect(api.stop).toHaveBeenCalledExactlyOnceWith('my_node');
    expect(gone).not.toHaveBeenCalled();

    await finish('my_node');
    expect(gone).toHaveBeenCalledExactlyOnceWith(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('is killed when it does not end within 3 s', async () => {
    const { api, node } = setup();
    act(() => void node.start());
    act(() => void node.stop());

    await act(() => vi.advanceTimersByTimeAsync(3000));

    expect(api.stop).toHaveBeenCalledTimes(2);
  });

  it('has nothing to stop while it does not run', async () => {
    const { api, node } = setup();

    expect(await node.stop()).toBe(false);
    expect(api.stop).not.toHaveBeenCalled();
  });

  it('is none without the app, without code, or when there is no such node', () => {
    const { result } = renderHook(() => useNodeScripts(undefined as NodeRunnerApi | undefined));
    expect(result.current.claim(result.current.scripts[0].id)).toBeNull();

    const { result: other } = renderHook(() => useNodeScripts(fakeNodeRunner().api));
    expect(other.current.claim('gone')).toBeNull();
    act(() => other.current.change((scripts) => updateScript(scripts, scripts[0].id, { code: ' \n' })));
    expect(other.current.claim(other.current.scripts[0].id)).toBeNull();
  });
});
