// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ConsoleOutcome, NodeRunnerApi } from '../../electron/ipc';
import { NodeEditorPanel } from './NodeEditorPanel';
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
  const listeners = new Set<(chunk: string) => void>();
  const pending: ((outcome: ConsoleOutcome) => void)[] = [];
  const api: NodeRunnerApi = {
    run: vi.fn((_name: string, _code: string) => new Promise<ConsoleOutcome>((resolve) => pending.push(resolve))),
    stop: vi.fn(async () => {}),
    onOutput: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
  return {
    api,
    emit: (chunk: string) => act(() => listeners.forEach((listener) => listener(chunk))),
    finish: (outcome: ConsoleOutcome = { ok: true, exitCode: 0 }) => act(async () => pending.shift()?.(outcome)),
  };
}

const name = () => screen.getByRole('textbox', { name: 'ノードの名前' });
const code = () => screen.getByRole('textbox', { name: 'コード' });
const output = () => screen.getByRole('log', { name: 'ノードの出力' });
const button = (label: string) => screen.getByRole('button', { name: label });

describe('NodeEditorPanel', () => {
  it('starts with a small node that can be run as it is', () => {
    const { api } = createApi();
    render(<NodeEditorPanel api={api} connected />);

    expect(name()).toHaveValue('my_node');
    expect(code()).toHaveValue(STARTER_CODE);
    expect(button('実行')).toBeEnabled();
  });

  it('loads a template: its code, its name, and what it does', () => {
    const { api } = createApi();
    render(<NodeEditorPanel api={api} connected />);
    const picker = screen.getByRole('combobox', { name: 'ひな形' });
    expect(picker).toHaveValue('talker');
    expect(screen.getByText(templateById('talker').description)).toBeInTheDocument();

    // Choosing shows what the template does, but keeps the code until it is loaded.
    fireEvent.change(picker, { target: { value: 'converter' } });
    expect(screen.getByText(templateById('converter').description)).toBeInTheDocument();
    expect(code()).toHaveValue(STARTER_CODE);

    fireEvent.click(button('読み込む'));
    expect(code()).toHaveValue(templateById('converter').code);
    expect(name()).toHaveValue('my_converter');
  });

  it('does not load a template over a running node', () => {
    const { api } = createApi();
    render(<NodeEditorPanel api={api} connected />);

    fireEvent.click(button('実行'));

    expect(button('読み込む')).toBeDisabled();
    expect(code()).toHaveAttribute('readonly');
  });

  it('runs the code under the name and shows what the node prints as it arrives', async () => {
    const { api, emit, finish } = createApi();
    render(<NodeEditorPanel api={api} connected />);
    fireEvent.change(name(), { target: { value: 'talker' } });
    fireEvent.change(code(), { target: { value: 'print("hi")\n' } });

    fireEvent.click(button('実行'));

    expect(api.run).toHaveBeenCalledExactlyOnceWith('talker', 'print("hi")\n');
    expect(output()).toHaveTextContent('[talker を起動しました]');
    emit('hi\n');
    expect(output()).toHaveTextContent('hi');
    // The code stays in the editor, but cannot be changed under a running node's feet.
    expect(code()).toHaveValue('print("hi")\n');
    expect(name()).toBeDisabled();

    await finish();
    expect(output()).toHaveTextContent('[talker が終了しました]');
    expect(button('実行')).toBeEnabled();
  });

  it('shows the exit code of a node that failed, after its traceback', async () => {
    const { api, emit, finish } = createApi();
    render(<NodeEditorPanel api={api} connected />);

    fireEvent.click(button('実行'));
    emit('Traceback (most recent call last):\nNameError: name "x" is not defined\n');
    await finish({ ok: true, exitCode: 1 });

    expect(output()).toHaveTextContent('NameError');
    expect(output()).toHaveTextContent('[終了コード 1]');
  });

  it('says why a node could not be started', async () => {
    const { api, finish } = createApi();
    render(<NodeEditorPanel api={api} connected />);

    fireEvent.click(button('実行'));
    await finish({ ok: false, error: 'The code is too long.' });

    expect(output()).toHaveTextContent('[実行できませんでした: The code is too long.]');
  });

  it('stops the running node, and offers to kill it when asked again', async () => {
    const { api, finish } = createApi();
    render(<NodeEditorPanel api={api} connected />);
    fireEvent.click(button('実行'));

    fireEvent.click(button('停止'));
    expect(api.stop).toHaveBeenCalledTimes(1);

    fireEvent.click(button('強制停止'));
    expect(api.stop).toHaveBeenCalledTimes(2);

    await finish({ ok: true, exitCode: null });
    expect(output()).toHaveTextContent('[停止しました]');
  });

  it.each(['', 'My Node', '9lives', 'a-b'])('does not run under the name %j, and says what a name may be', (bad) => {
    const { api } = createApi();
    render(<NodeEditorPanel api={api} connected />);

    fireEvent.change(name(), { target: { value: bad } });

    expect(button('実行')).toBeDisabled();
    expect(screen.getByText(/小文字で始め/)).toBeInTheDocument();
  });

  it('does not run empty code', () => {
    const { api } = createApi();
    render(<NodeEditorPanel api={api} connected />);

    fireEvent.change(code(), { target: { value: '  \n' } });

    expect(button('実行')).toBeDisabled();
  });

  it('clears the output', () => {
    const { api, emit } = createApi();
    render(<NodeEditorPanel api={api} connected />);
    fireEvent.click(button('実行'));
    emit('hi\n');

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

  it('stops the running node when the panel goes away', () => {
    const { api } = createApi();
    const { unmount } = render(<NodeEditorPanel api={api} connected />);
    fireEvent.click(button('実行'));

    unmount();

    expect(api.stop).toHaveBeenCalledTimes(1);
  });
});
