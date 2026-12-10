// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConsoleOutcome, NodeRunnerApi } from '../../electron/ipc';
import { NodeEditorPanel } from './NodeEditorPanel';
import { MAX_SCRIPTS, SCRIPTS_STORAGE_KEY, parseScripts } from './nodeScripts';
import { STARTER_CODE, templateById } from './nodeTemplates';

// CodeMirror is tested on its own (CodeEditor.test.tsx); here a plain text area stands in for it.
vi.mock('./CodeEditor', () => ({
  CodeEditor: (props: { label: string; value: string; onChange: (value: string) => void; readOnly?: boolean }) => (
    <textarea
      aria-label={props.label}
      value={props.value}
      readOnly={props.readOnly}
      onChange={(e) => props.onChange(e.target.value)}
    />
  ),
}));

/** A runner whose nodes run until the test ends them. */
function createApi() {
  const listeners = new Set<(name: string, chunk: string) => void>();
  const pending = new Map<string, (outcome: ConsoleOutcome) => void>();
  const api: NodeRunnerApi = {
    run: vi.fn((name: string, _code: string) => new Promise<ConsoleOutcome>((resolve) => pending.set(name, resolve))),
    stop: vi.fn(async (_name: string) => {}),
    onOutput: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
  return {
    api,
    emit: (name: string, chunk: string) => act(() => listeners.forEach((listener) => listener(name, chunk))),
    finish: (name: string, outcome: ConsoleOutcome = { ok: true, exitCode: 0 }) =>
      act(async () => {
        pending.get(name)?.(outcome);
        pending.delete(name);
      }),
  };
}

const name = () => screen.getByRole('textbox', { name: 'ノードの名前' });
const code = () => screen.getByRole('textbox', { name: 'コード' });
const output = () => screen.getByRole('log', { name: 'ノードの出力' });
const button = (label: string) => screen.getByRole('button', { name: label });
const list = () => screen.getByRole('list', { name: 'ノード一覧' });
const entries = () => within(list()).getAllByRole('button').map((b) => b.textContent);
const entry = (label: string | RegExp) => within(list()).getByRole('button', { name: label });
const saved = () => parseScripts(localStorage.getItem(SCRIPTS_STORAGE_KEY));

function addFrom(template: string) {
  fireEvent.change(screen.getByRole('combobox', { name: 'ひな形' }), { target: { value: template } });
  fireEvent.click(button('ひな形から追加'));
}

beforeEach(() => localStorage.clear());

describe('NodeEditorPanel', () => {
  it('starts with one small node that can be run as it is', () => {
    const { api } = createApi();
    render(<NodeEditorPanel api={api} connected />);

    expect(entries()).toEqual(['my_node']);
    expect(name()).toHaveValue('my_node');
    expect(code()).toHaveValue(STARTER_CODE);
    expect(button('実行')).toBeEnabled();
  });

  it('adds a node from a template and shows it, keeping the others', () => {
    const { api } = createApi();
    render(<NodeEditorPanel api={api} connected />);
    fireEvent.change(screen.getByRole('combobox', { name: 'ひな形' }), { target: { value: 'converter' } });
    expect(screen.getByText(templateById('converter').description)).toBeInTheDocument();
    // Choosing alone changes nothing.
    expect(entries()).toEqual(['my_node']);

    fireEvent.click(button('ひな形から追加'));

    expect(entries()).toEqual(['my_node', 'my_converter']);
    expect(entry('my_converter')).toHaveAttribute('aria-pressed', 'true');
    expect(name()).toHaveValue('my_converter');
    expect(code()).toHaveValue(templateById('converter').code);

    fireEvent.click(entry('my_node'));
    expect(code()).toHaveValue(STARTER_CODE);
  });

  it('stops adding at the limit', () => {
    const { api } = createApi();
    render(<NodeEditorPanel api={api} connected />);
    for (let i = 1; i < MAX_SCRIPTS; i++) addFrom('talker');

    expect(entries()).toHaveLength(MAX_SCRIPTS);
    expect(button('ひな形から追加')).toBeDisabled();
  });

  it('runs the code under the name and shows what the node prints as it arrives', async () => {
    const { api, emit, finish } = createApi();
    render(<NodeEditorPanel api={api} connected />);
    fireEvent.change(name(), { target: { value: 'talker' } });
    fireEvent.change(code(), { target: { value: 'print("hi")\n' } });

    fireEvent.click(button('実行'));

    expect(api.run).toHaveBeenCalledExactlyOnceWith('talker', 'print("hi")\n');
    expect(output()).toHaveTextContent('[talker を起動しました]');
    emit('talker', 'hi\n');
    expect(output()).toHaveTextContent('hi');
    // Neither the name nor the code can be changed under a running node's feet.
    expect(name()).toBeDisabled();
    expect(code()).toHaveAttribute('readonly');
    expect(entry(/talker/)).toHaveTextContent('●');

    await finish('talker');
    expect(output()).toHaveTextContent('[talker が終了しました]');
    expect(button('実行')).toBeEnabled();
    expect(entry(/talker/)).not.toHaveTextContent('●');
  });

  it('runs two nodes at once, each with its own output and its own stop', async () => {
    const { api, emit, finish } = createApi();
    render(<NodeEditorPanel api={api} connected />);
    fireEvent.click(button('実行'));
    addFrom('listener');
    fireEvent.click(button('実行'));
    expect(api.run).toHaveBeenCalledTimes(2);

    emit('my_node', 'from the talker\n');
    emit('my_listener', 'from the listener\n');

    expect(output()).toHaveTextContent('from the listener');
    expect(output()).not.toHaveTextContent('from the talker');
    fireEvent.click(button('停止'));
    expect(api.stop).toHaveBeenCalledExactlyOnceWith('my_listener');
    await finish('my_listener', { ok: true, exitCode: null });
    expect(output()).toHaveTextContent('[停止しました]');

    fireEvent.click(entry(/my_node/));
    expect(output()).toHaveTextContent('from the talker');
    expect(output()).not.toHaveTextContent('from the listener');
    expect(button('停止')).toBeInTheDocument();
  });

  it('shows the exit code of a node that failed, after its traceback', async () => {
    const { api, emit, finish } = createApi();
    render(<NodeEditorPanel api={api} connected />);

    fireEvent.click(button('実行'));
    emit('my_node', 'Traceback (most recent call last):\nNameError: name "x" is not defined\n');
    await finish('my_node', { ok: true, exitCode: 1 });

    expect(output()).toHaveTextContent('NameError');
    expect(output()).toHaveTextContent('[終了コード 1]');
  });

  it('says why a node could not be started', async () => {
    const { api, finish } = createApi();
    render(<NodeEditorPanel api={api} connected />);

    fireEvent.click(button('実行'));
    await finish('my_node', { ok: false, error: 'The code is too long.' });

    expect(output()).toHaveTextContent('[実行できませんでした: The code is too long.]');
  });

  it('offers to kill a node that was asked to stop', () => {
    const { api } = createApi();
    render(<NodeEditorPanel api={api} connected />);
    fireEvent.click(button('実行'));

    fireEvent.click(button('停止'));
    fireEvent.click(button('強制停止'));

    expect(api.stop).toHaveBeenCalledTimes(2);
  });

  it.each(['', 'My Node', '9lives', 'a-b'])('does not run under the name %j, and says what a name may be', (bad) => {
    const { api } = createApi();
    render(<NodeEditorPanel api={api} connected />);

    fireEvent.change(name(), { target: { value: bad } });

    expect(button('実行')).toBeDisabled();
    expect(screen.getByText(/小文字で始め/)).toBeInTheDocument();
    // The list and what is saved keep the last good name.
    expect(entries()).toEqual(['my_node']);
  });

  it('does not let two nodes have one name', () => {
    const { api } = createApi();
    render(<NodeEditorPanel api={api} connected />);
    addFrom('listener');

    fireEvent.change(name(), { target: { value: 'my_node' } });

    expect(screen.getByText('同じ名前のノードがあります')).toBeInTheDocument();
    expect(button('実行')).toBeDisabled();
    expect(entries()).toEqual(['my_node', 'my_listener']);
  });

  it('does not run empty code', () => {
    const { api } = createApi();
    render(<NodeEditorPanel api={api} connected />);

    fireEvent.change(code(), { target: { value: '  \n' } });

    expect(button('実行')).toBeDisabled();
  });

  it('removes a node only when asked twice, and never the last one or a running one', () => {
    const { api } = createApi();
    render(<NodeEditorPanel api={api} connected />);
    expect(button('削除')).toBeDisabled();
    addFrom('listener');

    fireEvent.click(button('削除'));
    expect(entries()).toEqual(['my_node', 'my_listener']);
    fireEvent.click(button('本当に削除'));

    expect(entries()).toEqual(['my_node']);
    expect(name()).toHaveValue('my_node');

    addFrom('listener');
    fireEvent.click(button('実行'));
    expect(button('削除')).toBeDisabled();
  });

  it('forgets a first request to remove when another node is chosen', () => {
    const { api } = createApi();
    render(<NodeEditorPanel api={api} connected />);
    addFrom('listener');
    fireEvent.click(button('削除'));

    fireEvent.click(entry('my_node'));

    expect(button('削除')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '本当に削除' })).not.toBeInTheDocument();
  });

  it('saves the nodes, and shows them again the next time', () => {
    const { api } = createApi();
    const first = render(<NodeEditorPanel api={api} connected />);
    fireEvent.change(code(), { target: { value: 'print("mine")\n' } });
    fireEvent.change(name(), { target: { value: 'mine' } });
    addFrom('listener');

    expect(saved().map((s) => [s.name, s.code])).toEqual([
      ['mine', 'print("mine")\n'],
      ['my_listener', templateById('listener').code],
    ]);

    first.unmount();
    render(<NodeEditorPanel api={api} connected />);
    expect(entries()).toEqual(['mine', 'my_listener']);
    expect(code()).toHaveValue('print("mine")\n');
  });

  it('clears the output of the node shown', () => {
    const { api, emit } = createApi();
    render(<NodeEditorPanel api={api} connected />);
    fireEvent.click(button('実行'));
    emit('my_node', 'hi\n');

    fireEvent.click(button('出力をクリア'));

    expect(output()).toHaveTextContent('');
  });

  it('explains that it needs the app, and that it needs ROS 2 running', () => {
    const { rerender } = render(<NodeEditorPanel api={undefined} connected />);
    expect(screen.getByText(/KaiRos アプリの中でだけ/)).toBeInTheDocument();
    expect(button('実行')).toBeDisabled();

    const { api } = createApi();
    rerender(<NodeEditorPanel api={api} connected={false} />);
    expect(screen.getByText(/ROS 2 を起動すると/)).toBeInTheDocument();
    expect(button('実行')).toBeDisabled();
  });

  it('stops every running node when the panel goes away', () => {
    const { api } = createApi();
    const { unmount } = render(<NodeEditorPanel api={api} connected />);
    fireEvent.click(button('実行'));
    addFrom('listener');
    fireEvent.click(button('実行'));

    unmount();

    expect(vi.mocked(api.stop).mock.calls.map(([n]) => n).sort()).toEqual(['my_listener', 'my_node']);
  });
});
