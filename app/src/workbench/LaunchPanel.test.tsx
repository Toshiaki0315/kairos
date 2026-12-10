// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { LaunchApi, LaunchFileResult, LaunchLinesResult } from '../../electron/ipc';
import { LaunchPanel } from './LaunchPanel';

const FILE: LaunchFileResult = {
  ok: true,
  command: 'ros2 launch kairos_nodes kairos.launch.py',
  path: '/ros2_ws/install/kairos_nodes/share/kairos_nodes/launch/kairos.launch.py',
  text: 'from launch import LaunchDescription\n',
};

const LIFECYCLE = [
  '2026-12-10T10:39:43.3Z [INFO] [launch]: All log files can be found below /root/.ros/log/a',
  '2026-12-10T10:39:43.6Z [INFO] [rosbridge_websocket-1]: process started with pid [26]',
  '2026-12-10T10:39:43.6Z [INFO] [device_manager-3]: process started with pid [28]',
];

function createApi(file: LaunchFileResult = FILE, lifecycle: LaunchLinesResult = { ok: true, lines: LIFECYCLE }) {
  const listeners = new Set<(chunk: string) => void>();
  const api = {
    readFile: vi.fn(async () => file),
    lifecycle: vi.fn(async () => lifecycle),
    follow: vi.fn(async () => ({ ok: true as const })),
    unfollow: vi.fn(async () => {}),
    onOutput: vi.fn((listener: (chunk: string) => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    }),
  } satisfies LaunchApi;
  return {
    api,
    emit: (chunk: string) => act(() => listeners.forEach((listener) => listener(chunk))),
    listenerCount: () => listeners.size,
  };
}

const processes = () => screen.getByRole('table', { name: '起動したプロセス' });
const row = (name: string) => within(processes()).getByRole('row', { name: new RegExp(name) });
const output = () => screen.getByRole('log', { name: 'launch の出力' });

async function open(api: LaunchApi, connected = true) {
  const view = render(<LaunchPanel api={api} connected={connected} />);
  await act(async () => {});
  return view;
}

describe('LaunchPanel', () => {
  it('shows the launch command and the launch file the container runs', async () => {
    const { api } = createApi();
    await open(api);

    expect(screen.getByText('ros2 launch kairos_nodes kairos.launch.py')).toBeInTheDocument();
    expect(screen.getByText(FILE.ok ? FILE.path : '')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'launch ファイルの中身' })).toHaveTextContent('from launch import LaunchDescription');
  });

  it('lists the processes launch started, from the whole log', async () => {
    const { api } = createApi();
    await open(api);

    expect(within(row('rosbridge_websocket-1')).getByText('26')).toBeInTheDocument();
    expect(row('device_manager-3')).toHaveTextContent('動作中');
  });

  it('follows the log, and marks a process that dies while it is shown', async () => {
    const { api, emit } = createApi();
    await open(api);
    expect(api.follow).toHaveBeenCalledTimes(1);

    emit('2026-12-10T10:40:00.0Z [device_manager-3] [INFO] [1.5] [device_manager]: sensor added: /sensors/rear\n');
    emit("2026-12-10T10:41:00.0Z [ERROR] [device_manager-3]: process has died [pid 28, exit code -9, cmd 'x'].\n");

    expect(output()).toHaveTextContent('sensor added: /sensors/rear');
    expect(row('device_manager-3')).toHaveTextContent('異常終了（終了コード -9）');
  });

  it('shows one process, or only warnings and worse', async () => {
    const { api, emit } = createApi();
    await open(api);
    emit(
      [
        '2026-12-10T10:40:00.0Z [rosbridge_websocket-1] [INFO] [1.0] [rosbridge_websocket]: Client connected. 1 clients total.',
        '2026-12-10T10:40:01.0Z [device_manager-3] [INFO] [1.0] [device_manager]: sensor added: /sensors/rear',
        '2026-12-10T10:40:02.0Z [device_manager-3] [WARN] [1.0] [servos.arm]: angle 200.0 is out of range',
        '',
      ].join('\n'),
    );

    fireEvent.change(screen.getByRole('combobox', { name: 'プロセス' }), { target: { value: 'device_manager-3' } });
    expect(output()).not.toHaveTextContent('Client connected');
    expect(output()).toHaveTextContent('sensor added');

    fireEvent.change(screen.getByRole('combobox', { name: 'レベル' }), { target: { value: 'WARN' } });
    expect(output()).not.toHaveTextContent('sensor added');
    expect(output()).toHaveTextContent('angle 200.0 is out of range');
  });

  it('starts over when the stack comes back, and stops following when it goes away or the panel closes', async () => {
    const { api, emit, listenerCount } = createApi();
    const { rerender, unmount } = await open(api);
    emit('2026-12-10T10:40:00.0Z [device_manager-3] [INFO] [1.0] [device_manager]: before the restart\n');

    rerender(<LaunchPanel api={api} connected={false} />);
    expect(api.unfollow).toHaveBeenCalledTimes(1);
    rerender(<LaunchPanel api={api} connected />);
    await act(async () => {});

    expect(api.follow).toHaveBeenCalledTimes(2);
    expect(api.lifecycle).toHaveBeenCalledTimes(2);
    // follow() sends the last lines again, so what was shown goes first.
    expect(output()).not.toHaveTextContent('before the restart');

    unmount();
    expect(api.unfollow).toHaveBeenCalledTimes(2);
    expect(listenerCount()).toBe(0);
  });

  it('says why the launch file or the processes could not be read', async () => {
    const { api } = createApi({ ok: false, error: 'no such service: ros2' }, { ok: false, error: 'docker failed' });
    await open(api);

    expect(screen.getByText(/launch ファイルを読めませんでした: no such service: ros2/)).toBeInTheDocument();
    expect(screen.getByText(/プロセスの記録を読めませんでした: docker failed/)).toBeInTheDocument();
  });

  it('waits for the stack, and explains itself outside the KaiRos app', async () => {
    const { api } = createApi();
    const { unmount } = await open(api, false);
    expect(api.follow).not.toHaveBeenCalled();
    expect(screen.getByText(/ROS 2 を起動すると/)).toBeInTheDocument();
    unmount();

    render(<LaunchPanel api={undefined} connected />);
    expect(screen.getByText('launch の表示は KaiRos アプリの中でだけ使えます。')).toBeInTheDocument();
  });
});
