// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ConsoleApi, ConsoleOutcome } from '../../electron/ipc';
import { ConsolePanel } from './ConsolePanel';

/** A console whose commands run until the test ends them. */
function createApi() {
  const listeners = new Set<(chunk: string) => void>();
  const pending: ((outcome: ConsoleOutcome) => void)[] = [];
  const api: ConsoleApi = {
    run: vi.fn((_commandLine: string) => new Promise<ConsoleOutcome>((resolve) => pending.push(resolve))),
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
    listenerCount: () => listeners.size,
  };
}

const input = () => screen.getByRole('combobox', { name: 'コマンド' });
const output = () => screen.getByRole('log', { name: '出力' });
const button = (name: string) => screen.getByRole('button', { name });

function type(commandLine: string) {
  fireEvent.change(input(), { target: { value: commandLine } });
}

function run(commandLine: string) {
  type(commandLine);
  fireEvent.click(button('実行'));
}

describe('ConsolePanel', () => {
  it('runs the typed command in the container and shows its output as it arrives', async () => {
    const { api, emit, finish } = createApi();
    render(<ConsolePanel api={api} connected />);

    run('ros2 topic list');

    expect(api.run).toHaveBeenCalledExactlyOnceWith('ros2 topic list');
    expect(input()).toHaveValue('');
    emit('/emergency_stop\n');
    emit('/motors/main/cmd_vel\n');
    expect(output()).toHaveTextContent('$ ros2 topic list /emergency_stop /motors/main/cmd_vel');

    await finish();
    expect(button('実行')).toBeInTheDocument();
  });

  it('runs the command when Enter is pressed', () => {
    const { api } = createApi();
    render(<ConsolePanel api={api} connected />);

    type('ros2 node list');
    fireEvent.submit(input());

    expect(api.run).toHaveBeenCalledWith('ros2 node list');
  });

  it('does not run an empty command', () => {
    const { api } = createApi();
    render(<ConsolePanel api={api} connected />);

    type('   ');

    expect(button('実行')).toBeDisabled();
    fireEvent.submit(input());
    expect(api.run).not.toHaveBeenCalled();
  });

  it('offers to stop a running command, then to kill it', async () => {
    const { api, finish } = createApi();
    render(<ConsolePanel api={api} connected />);
    run('ros2 topic echo /sensors/front/distance');

    expect(screen.queryByRole('button', { name: '実行' })).toBeNull();
    expect(input()).toBeDisabled();
    fireEvent.click(button('停止'));
    expect(api.stop).toHaveBeenCalledTimes(1);

    fireEvent.click(button('強制停止'));
    expect(api.stop).toHaveBeenCalledTimes(2);

    await finish({ ok: true, exitCode: null });
    expect(output()).toHaveTextContent('[停止しました]');
    expect(input()).toBeEnabled();
  });

  it('shows the exit code of a failed command', async () => {
    const { api, emit, finish } = createApi();
    render(<ConsolePanel api={api} connected />);
    run('ros2 topic info /nope');

    emit('Unknown topic\n');
    await finish({ ok: true, exitCode: 1 });

    expect(output()).toHaveTextContent('Unknown topic [終了コード 1]');
  });

  it('starts the next command on a new line when the last output did not end with one', async () => {
    const { api, emit, finish } = createApi();
    render(<ConsolePanel api={api} connected />);
    run('printf hi');
    emit('hi');
    await finish();

    run('true');

    expect(output().textContent).toBe('$ printf hi\nhi\n$ true\n');
  });

  it('shows why a command could not run', async () => {
    const { api, finish } = createApi();
    render(<ConsolePanel api={api} connected />);
    run('ros2 topic list');

    await finish({ ok: false, error: 'A command is already running.' });

    expect(output()).toHaveTextContent('[実行できませんでした: A command is already running.]');
  });

  it('ends the command and says why when the request to run it fails', async () => {
    // Left unhandled, this kept "running" for good: nothing more could be run or stopped.
    const { api } = createApi();
    vi.mocked(api.run).mockRejectedValueOnce(new Error("Error invoking remote method 'console:run'"));
    render(<ConsolePanel api={api} connected />);

    run('ros2 topic list');
    await act(async () => {});

    expect(output()).toHaveTextContent("[実行できませんでした: Error invoking remote method 'console:run']");
    type('ros2 node list');
    expect(button('実行')).toBeEnabled();
  });

  it('recalls earlier commands with the arrow keys', async () => {
    const { api, finish } = createApi();
    render(<ConsolePanel api={api} connected />);
    run('ros2 node list');
    await finish();
    run('ros2 topic list');
    await finish();
    type('half typed');

    fireEvent.keyDown(input(), { key: 'ArrowUp' });
    expect(input()).toHaveValue('ros2 topic list');
    fireEvent.keyDown(input(), { key: 'ArrowUp' });
    expect(input()).toHaveValue('ros2 node list');
    fireEvent.keyDown(input(), { key: 'ArrowUp' });
    expect(input()).toHaveValue('ros2 node list');

    fireEvent.keyDown(input(), { key: 'ArrowDown' });
    expect(input()).toHaveValue('ros2 topic list');
    fireEvent.keyDown(input(), { key: 'ArrowDown' });
    expect(input()).toHaveValue('half typed');
  });

  it('clears the output', async () => {
    const { api, emit, finish } = createApi();
    render(<ConsolePanel api={api} connected />);
    run('ros2 topic list');
    emit('/emergency_stop\n');
    await finish();

    fireEvent.click(button('クリア'));

    expect(output().textContent).toBe('');
  });

  it('cannot run commands until ROS 2 is connected, and says how to get there', () => {
    const { api } = createApi();
    render(<ConsolePanel api={api} connected={false} />);
    type('ros2 topic list');

    expect(button('実行')).toBeDisabled();
    expect(screen.getByText(/ROS 2 を起動すると/)).toBeInTheDocument();
    fireEvent.submit(input());
    expect(api.run).not.toHaveBeenCalled();
  });

  it('says so when the window has no console, such as a plain browser', () => {
    render(<ConsolePanel api={undefined} connected />);

    expect(input()).toBeDisabled();
    expect(screen.getByText(/KaiRos アプリの中でだけ/)).toBeInTheDocument();
  });

  it('stops listening and stops a running command when it goes away', () => {
    const { api, listenerCount } = createApi();
    const { unmount } = render(<ConsolePanel api={api} connected />);
    run('ros2 topic echo /a');
    expect(listenerCount()).toBe(1);

    unmount();

    expect(listenerCount()).toBe(0);
    expect(api.stop).toHaveBeenCalled();
  });

  it('does not stop anything when it goes away idle', () => {
    const { api } = createApi();
    const { unmount } = render(<ConsolePanel api={api} connected />);

    unmount();

    expect(api.stop).not.toHaveBeenCalled();
  });
});
