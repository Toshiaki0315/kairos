// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FileOpenResult, FileSaveResult, NodeFileApi, NodeRunnerApi } from '../../electron/ipc';
import { NodeEditorPanel as Panel } from './NodeEditorPanel';
import { codeMark, MAX_CODE_BYTES, MAX_SCRIPTS, SCRIPTS_STORAGE_KEY, parseScripts } from './nodeScripts';
import { STARTER_CODE, templateById } from './nodeTemplates';
import { fakeNodeRunner } from './testing/fakeNodeRunner';
import { useNodeScripts } from './useNodeScripts';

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

function NodeEditorPanel({ api, connected, files }: { api: NodeRunnerApi | undefined; connected: boolean; files?: NodeFileApi }) {
  const nodes = useNodeScripts(api);
  return (
    <>
      <Panel nodes={nodes} connected={connected} files={files} />
      {/* What the trial section does when it lets a trial run the first node. */}
      <button type="button" onClick={() => void nodes.claim(nodes.scripts[0].id)}>
        試験で使う
      </button>
    </>
  );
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
afterEach(() => void vi.unstubAllGlobals());

describe('NodeEditorPanel', () => {
  it('starts with one small node that can be run as it is', () => {
    const { api } = fakeNodeRunner();
    render(<NodeEditorPanel api={api} connected />);

    expect(entries()).toEqual(['my_node']);
    expect(name()).toHaveValue('my_node');
    expect(code()).toHaveValue(STARTER_CODE);
    expect(button('実行')).toBeEnabled();
  });

  it('adds a node from a template and shows it, keeping the others', () => {
    const { api } = fakeNodeRunner();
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
    const { api } = fakeNodeRunner();
    render(<NodeEditorPanel api={api} connected />);
    for (let i = 1; i < MAX_SCRIPTS; i++) addFrom('talker');

    expect(entries()).toHaveLength(MAX_SCRIPTS);
    expect(button('ひな形から追加')).toBeDisabled();
  });

  it('runs the code under the name and shows what the node prints as it arrives', async () => {
    const { api, emit, finish } = fakeNodeRunner();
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
    const { api, emit, finish } = fakeNodeRunner();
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
    const { api, emit, finish } = fakeNodeRunner();
    render(<NodeEditorPanel api={api} connected />);

    fireEvent.click(button('実行'));
    emit('my_node', 'Traceback (most recent call last):\nNameError: name "x" is not defined\n');
    await finish('my_node', { ok: true, exitCode: 1 });

    expect(output()).toHaveTextContent('NameError');
    expect(output()).toHaveTextContent('[終了コード 1]');
  });

  it('says why a node could not be started', async () => {
    const { api, finish } = fakeNodeRunner();
    render(<NodeEditorPanel api={api} connected />);

    fireEvent.click(button('実行'));
    await finish('my_node', { ok: false, error: 'The code is too long.' });

    expect(output()).toHaveTextContent('[実行できませんでした: The code is too long.]');
  });

  it('offers to kill a node that was asked to stop', () => {
    const { api } = fakeNodeRunner();
    render(<NodeEditorPanel api={api} connected />);
    fireEvent.click(button('実行'));

    fireEvent.click(button('停止'));
    fireEvent.click(button('強制停止'));

    expect(api.stop).toHaveBeenCalledTimes(2);
  });

  it.each(['', 'My Node', '9lives', 'a-b'])('does not run under the name %j, and says what a name may be', (bad) => {
    const { api } = fakeNodeRunner();
    render(<NodeEditorPanel api={api} connected />);

    fireEvent.change(name(), { target: { value: bad } });

    expect(button('実行')).toBeDisabled();
    expect(screen.getByText(/小文字で始め/)).toBeInTheDocument();
    // The list and what is saved keep the last good name.
    expect(entries()).toEqual(['my_node']);
  });

  it('does not let two nodes have one name', () => {
    const { api } = fakeNodeRunner();
    render(<NodeEditorPanel api={api} connected />);
    addFrom('listener');

    fireEvent.change(name(), { target: { value: 'my_node' } });

    expect(screen.getByText('同じ名前のノードがあります')).toBeInTheDocument();
    expect(button('実行')).toBeDisabled();
    expect(entries()).toEqual(['my_node', 'my_listener']);
  });

  it('does not run empty code', () => {
    const { api } = fakeNodeRunner();
    render(<NodeEditorPanel api={api} connected />);

    fireEvent.change(code(), { target: { value: '  \n' } });

    expect(button('実行')).toBeDisabled();
  });

  it('does not run code that is too long, says so, and still has it the next time', () => {
    const { api } = fakeNodeRunner();
    const long = 'x'.repeat(MAX_CODE_BYTES + 1);
    const first = render(<NodeEditorPanel api={api} connected />);
    expect(screen.queryByText(/長すぎて/)).toBeNull();

    fireEvent.change(code(), { target: { value: long } });

    expect(button('実行')).toBeDisabled();
    expect(screen.getByText(/コードが長すぎて実行できません/)).toBeInTheDocument();

    first.unmount();
    render(<NodeEditorPanel api={api} connected />);
    expect(code()).toHaveValue(long);
    fireEvent.change(code(), { target: { value: 'print(1)\n' } });
    expect(button('実行')).toBeEnabled();
    expect(screen.queryByText(/長すぎて/)).toBeNull();
  });

  it('warns while the nodes cannot be kept for the next time', () => {
    render(<NodeEditorPanel api={fakeNodeRunner().api} connected />);
    expect(screen.queryByRole('alert')).toBeNull();
    const setItem = () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
    vi.stubGlobal('localStorage', { setItem });

    fireEvent.change(code(), { target: { value: 'print(1)\n' } });
    expect(screen.getByRole('alert')).toHaveTextContent('次に開いたときのために残せませんでした');

    vi.unstubAllGlobals();
    fireEvent.change(code(), { target: { value: 'print(2)\n' } });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('removes a node only when asked twice, and never the last one or a running one', () => {
    const { api } = fakeNodeRunner();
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
    const { api } = fakeNodeRunner();
    render(<NodeEditorPanel api={api} connected />);
    addFrom('listener');
    fireEvent.click(button('削除'));

    fireEvent.click(entry('my_node'));

    expect(button('削除')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '本当に削除' })).not.toBeInTheDocument();
  });

  it('saves the nodes, and shows them again the next time', () => {
    const { api } = fakeNodeRunner();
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
    const { api, emit } = fakeNodeRunner();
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

    const { api } = fakeNodeRunner();
    rerender(<NodeEditorPanel api={api} connected={false} />);
    expect(screen.getByText(/ROS 2 を起動すると/)).toBeInTheDocument();
    expect(button('実行')).toBeDisabled();
  });

  it('stops every running node when the panel goes away', () => {
    const { api } = fakeNodeRunner();
    const { unmount } = render(<NodeEditorPanel api={api} connected />);
    fireEvent.click(button('実行'));
    addFrom('listener');
    fireEvent.click(button('実行'));

    unmount();

    expect(vi.mocked(api.stop).mock.calls.map(([n]) => n).sort()).toEqual(['my_listener', 'my_node']);
  });

  it('shows the mark of the code, by which the results of a trial tell what drove', () => {
    render(<NodeEditorPanel api={fakeNodeRunner().api} connected />);
    expect(screen.getByText(`コード ${codeMark(STARTER_CODE)}`)).toBeInTheDocument();

    fireEvent.change(code(), { target: { value: 'print(1)\n' } });

    expect(screen.getByText(`コード ${codeMark('print(1)\n')}`)).toBeInTheDocument();
  });

  it('leaves a node alone while a trial uses it, also between two runs', () => {
    render(<NodeEditorPanel api={fakeNodeRunner().api} connected />);
    addFrom('listener');
    fireEvent.click(button('試験で使う'));
    expect(button('実行')).toBeEnabled();

    fireEvent.click(entry('my_node'));

    expect(screen.getByText(/繰り返し試験で使っています/)).toBeInTheDocument();
    expect(button('実行')).toBeDisabled();
    expect(button('削除')).toBeDisabled();
    expect(name()).toBeDisabled();
    expect(code()).toHaveAttribute('readonly');
  });
});

describe('the files of NodeEditorPanel', () => {
  function withFiles(opened: FileOpenResult = { ok: true, path: '/robot/my_stopper.py', text: 'print("止まる")\n' }) {
    const runner = fakeNodeRunner();
    const files = {
      save: vi.fn(async (_name: string, _code: string): Promise<FileSaveResult> => ({ ok: true, path: '/robot/mine.py' })),
      open: vi.fn(async (): Promise<FileOpenResult> => opened),
    };
    render(<NodeEditorPanel api={runner.api} connected files={files} />);
    return { ...runner, files };
  }
  const press = (label: string) => act(async () => void fireEvent.click(button(label)));

  it('saves the code shown under the name of the node, and says where it went', async () => {
    const { files } = withFiles();
    fireEvent.change(code(), { target: { value: 'print(1)\n' } });

    await press('ファイルに保存');

    expect(files.save).toHaveBeenCalledExactlyOnceWith('my_node', 'print(1)\n');
    expect(screen.getByText('保存しました: mine.py')).toBeInTheDocument();
  });

  it('adds a file as another node and shows it, without running it', async () => {
    const { api } = withFiles();

    await press('ファイルから追加');

    expect(entries()).toEqual(['my_node', 'my_stopper']);
    expect(name()).toHaveValue('my_stopper');
    expect(code()).toHaveValue('print("止まる")\n');
    expect(screen.getByText(/my_stopper\.py を追加しました。.*中身を確かめてから/)).toBeInTheDocument();
    expect(api.run).not.toHaveBeenCalled();
    fireEvent.click(entry('my_node'));
    expect(code()).toHaveValue(STARTER_CODE);
    // It was about the node added.
    expect(screen.queryByText(/追加しました/)).toBeNull();
  });

  it('says which name a file got when its own was taken', async () => {
    withFiles();
    await press('ファイルから追加');

    await press('ファイルから追加');

    expect(entries()).toEqual(['my_node', 'my_stopper', 'my_stopper_2']);
    expect(screen.getByText(/my_stopper\.py を my_stopper_2 として追加しました/)).toBeInTheDocument();
  });

  it('says why a file could not be saved or added, and nothing when that was canceled', async () => {
    const { files } = withFiles({ ok: false, error: 'UTF-8 のテキストではありません' });
    await press('ファイルから追加');
    expect(screen.getByRole('alert')).toHaveTextContent('追加できません: UTF-8 のテキストではありません');
    expect(entries()).toEqual(['my_node']);

    files.save.mockResolvedValueOnce({ ok: false, error: 'EACCES' });
    await press('ファイルに保存');
    expect(screen.getByRole('alert')).toHaveTextContent('保存できません: EACCES');

    files.save.mockRejectedValueOnce(new Error('gone'));
    await press('ファイルに保存');
    expect(screen.getByRole('alert')).toHaveTextContent('保存できません: gone');

    files.open.mockResolvedValueOnce({ ok: false, canceled: true });
    await press('ファイルから追加');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('keeps what was typed while the dialog was open', async () => {
    const { files } = withFiles();
    let answer!: (opened: FileOpenResult) => void;
    files.open.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    await press('ファイルから追加');
    expect(button('ファイルから追加')).toBeDisabled();
    fireEvent.change(code(), { target: { value: 'print("typed")\n' } });

    await act(async () => answer({ ok: true, path: '/robot/other.py', text: 'x' }));

    expect(entries()).toEqual(['my_node', 'other']);
    fireEvent.click(entry('my_node'));
    expect(code()).toHaveValue('print("typed")\n');
  });

  it('does not add beyond the limit, and says so', () => {
    withFiles();
    for (let i = 1; i < MAX_SCRIPTS; i++) addFrom('talker');

    expect(button('ファイルから追加')).toBeDisabled();
    expect(screen.getByText(/ノードは 10 個まで/)).toBeInTheDocument();
  });

  it('can save a node that runs or that a trial uses, as that changes nothing', () => {
    withFiles();
    fireEvent.click(button('実行'));
    expect(button('ファイルに保存')).toBeEnabled();
  });

  it('has no files outside the app', () => {
    render(<NodeEditorPanel api={undefined} connected />);
    expect(screen.queryByRole('button', { name: 'ファイルに保存' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'ファイルから追加' })).toBeNull();
  });
});
