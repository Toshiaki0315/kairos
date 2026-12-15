import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ContainerState } from '../../electron/container/types';
import type { IpcResult } from '../../electron/ipc';
import { ContainerHeader } from './ContainerHeader';

// @vitest-environment jsdom

describe('ContainerHeader', () => {
  /** What the main process would be: its state, its two actions, and the listener the header gave it. */
  const container = {
    getState: vi.fn(async (): Promise<ContainerState> => 'running'),
    onStateChange: vi.fn((listener: (state: ContainerState) => void) => {
      pushState = listener;
      return unsubscribe;
    }),
    start: vi.fn(async (): Promise<IpcResult> => ({ ok: true })),
    stop: vi.fn(async (): Promise<IpcResult> => ({ ok: true })),
  };
  const unsubscribe = vi.fn();
  let pushState: (state: ContainerState) => void = () => {};

  const header = () => render(<ContainerHeader rosState="connected" graph={null} mode="sandbox" onModeChange={() => {}} />);
  const startButton = () => screen.getByRole('button', { name: '▶ 起動' });
  const stopButton = () => screen.getByRole('button', { name: '■ 停止' });
  /** Renders the header once the main process has said the stack is in `state`. */
  const headerIn = async (state: ContainerState) => {
    container.getState.mockResolvedValue(state);
    const view = header();
    await waitFor(() => expect(view.container.querySelector(`.status-${state}`)).not.toBeNull());
    return view;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    container.getState.mockResolvedValue('running');
    container.start.mockResolvedValue({ ok: true });
    container.stop.mockResolvedValue({ ok: true });
    Object.defineProperty(window, 'kairos', { configurable: true, value: { container } });
  });

  afterEach(() => {
    Reflect.deleteProperty(window, 'kairos');
  });

  it('leaves the app name to the title bar and starts with the mode and the status', async () => {
    header();

    await waitFor(() => expect(screen.getByText('ROS 2 稼働中')).toBeInTheDocument());
    expect(screen.queryByText('KaiRos')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
    expect(screen.getByRole('banner').firstElementChild).toHaveTextContent('Sandbox / 自由実験モード');
  });

  it.each<[ContainerState, string, { start: boolean; stop: boolean }]>([
    ['idle', '停止中', { start: true, stop: false }],
    ['checking', '環境を確認中…', { start: false, stop: false }],
    ['starting_colima', 'Colima を起動中…', { start: false, stop: false }],
    ['starting_ros2', 'ROS 2 を起動中…', { start: false, stop: false }],
    ['running', 'ROS 2 稼働中', { start: false, stop: true }],
    ['stopping', '停止処理中…', { start: false, stop: false }],
    // After a failure both are offered: try again, or clear away what did come up.
    ['error', 'エラー', { start: true, stop: true }],
  ])('in the state %s it says "%s" and offers only what can be done', async (state, label, can) => {
    const view = await headerIn(state);

    expect(view.container.querySelector(`.status-${state}`)).toHaveTextContent(label);
    expect(startButton()).toHaveProperty('disabled', !can.start);
    expect(stopButton()).toHaveProperty('disabled', !can.stop);
  });

  it('follows the states the main process sends, and stops listening when it is gone', async () => {
    const view = await headerIn('idle');

    act(() => pushState('starting_colima'));
    expect(screen.getByText('Colima を起動中…')).toBeInTheDocument();
    expect(startButton()).toBeDisabled();
    expect(stopButton()).toBeDisabled();

    act(() => pushState('running'));
    expect(screen.getByText('ROS 2 稼働中')).toBeInTheDocument();
    expect(stopButton()).toBeEnabled();

    view.unmount();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('shows the state of the connection to ROS next to the state of the stack', async () => {
    container.getState.mockResolvedValue('idle');
    const view = render(<ContainerHeader rosState="disconnected" graph={null} mode="sandbox" onModeChange={() => {}} />);

    await waitFor(() => expect(screen.getByText('停止中')).toBeInTheDocument());
    expect(view.container.querySelector('.ros-disconnected')).not.toBeNull();
    expect(view.container.querySelector('.ros-connected')).toBeNull();
  });

  it('starts the stack with the start button, and stops it with the stop button', async () => {
    await headerIn('idle');
    fireEvent.click(startButton());
    await waitFor(() => expect(container.start).toHaveBeenCalledTimes(1));
    expect(container.stop).not.toHaveBeenCalled();

    act(() => pushState('running'));
    fireEvent.click(stopButton());
    await waitFor(() => expect(container.stop).toHaveBeenCalledTimes(1));
    expect(container.start).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/./, { selector: '.error-message' })).not.toBeInTheDocument();
  });

  it('keeps both buttons off while a start is on its way, until the stack runs', async () => {
    let finish: (result: IpcResult) => void = () => {};
    container.start.mockReturnValue(new Promise<IpcResult>((resolve) => (finish = resolve)));
    await headerIn('idle');

    fireEvent.click(startButton());
    // The main process says so as soon as it begins, long before start() answers.
    act(() => pushState('checking'));
    expect(startButton()).toBeDisabled();
    expect(stopButton()).toBeDisabled();
    fireEvent.click(startButton());
    expect(container.start).toHaveBeenCalledTimes(1);

    act(() => pushState('running'));
    await act(async () => finish({ ok: true }));
    expect(startButton()).toBeDisabled();
    expect(stopButton()).toBeEnabled();
  });

  it('shows why an action failed', async () => {
    container.start.mockResolvedValue({ ok: false, error: 'colima is not installed' });
    await headerIn('idle');

    fireEvent.click(startButton());

    expect(await screen.findByText('colima is not installed')).toHaveClass('error-message');
  });

  it('takes the last failure away when the next action begins', async () => {
    container.start.mockResolvedValueOnce({ ok: false, error: 'docker did not answer' });
    let finish: (result: IpcResult) => void = () => {};
    container.start.mockReturnValueOnce(new Promise<IpcResult>((resolve) => (finish = resolve)));
    await headerIn('idle');
    fireEvent.click(startButton());
    await screen.findByText('docker did not answer');

    fireEvent.click(startButton());

    expect(screen.queryByText('docker did not answer')).not.toBeInTheDocument();
    await act(async () => finish({ ok: true }));
    expect(screen.queryByText('docker did not answer')).not.toBeInTheDocument();
  });

  it('shows why a stop failed, too', async () => {
    container.stop.mockResolvedValue({ ok: false, error: 'docker compose down failed' });
    await headerIn('running');

    fireEvent.click(stopButton());

    expect(await screen.findByText('docker compose down failed')).toBeInTheDocument();
  });
});
