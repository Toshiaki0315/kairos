// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { FakeRosClient } from '../ros/testing/FakeRosClient';
import type { Senders } from '../ros/rosGraph';
import { DiffDriveCard } from './DiffDriveCard';
import { renderCard, type DeviceCardProps } from './testing/renderCard';

/** A base that nobody but this window sends to. */
const Rover = (props: DeviceCardProps) => <DiffDriveCard senders={{}} {...props} />;

const diffDriveCard = (name: string) => screen.getByRole('region', { name: `差動二輪 ${name}` });

describe('DiffDriveCard', () => {
  it('drives a differential drive base with a Twist it keeps sending, and stops it', async () => {
    const { client } = renderCard(Rover, 'rover');
    const card = within(diffDriveCard('rover'));
    expect(card.getByTestId('diff-odom-rover')).toHaveTextContent('—');
    expect(card.getByText('/diff_drives/rover/cmd_vel')).toBeInTheDocument();
    expect(card.getByText('/diff_drives/rover/odom')).toBeInTheDocument();

    fireEvent.change(card.getByRole('slider', { name: '差動二輪 rover の前進の速さ' }), { target: { value: '0.2' } });
    fireEvent.change(card.getByRole('slider', { name: '差動二輪 rover の曲がる速さ' }), { target: { value: '0.5' } });
    const twist = { linear: { x: 0.2, y: 0, z: 0 }, angular: { x: 0, y: 0, z: 0.5 } };
    expect(client.published.at(-1)).toEqual({
      topic: '/diff_drives/rover/cmd_vel',
      messageType: 'geometry_msgs/msg/Twist',
      message: twist,
    });
    // Like a teleop, it keeps sending: the base stops when commands stop coming.
    const sent = client.published.length;
    await waitFor(() => expect(client.published.length).toBeGreaterThan(sent + 1));
    expect(client.published.at(-1)?.message).toEqual(twist);

    fireEvent.click(card.getByRole('button', { name: '差動二輪 rover を止める' }));
    expect(client.published.at(-1)?.message).toEqual({ linear: { x: 0, y: 0, z: 0 }, angular: { x: 0, y: 0, z: 0 } });
    expect(card.getByRole('slider', { name: '差動二輪 rover の前進の速さ' })).toHaveValue('0');
    const stopped = client.published.length;
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(client.published.length).toBe(stopped);
  });

  it('is no sender of a differential drive base any more soon after it was last driven by hand', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { client } = renderCard(Rover, 'rover');
      const card = within(diffDriveCard('rover'));
      const input = '/diff_drives/rover/cmd_vel';
      expect(client.openPublishers.has(input)).toBe(false);

      fireEvent.change(card.getByRole('slider', { name: '差動二輪 rover の前進の速さ' }), { target: { value: '0.2' } });
      await act(() => vi.advanceTimersByTimeAsync(5000));
      expect(client.openPublishers.has(input)).toBe(true);

      fireEvent.click(card.getByRole('button', { name: '差動二輪 rover を止める' }));
      await act(() => vi.advanceTimersByTimeAsync(2100));
      expect(client.openPublishers.has(input)).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('leaves a differential drive base to another node while that sends to its input', async () => {
    const client = new FakeRosClient();
    const base = (senders: Senders) => (
      <DiffDriveCard client={client} name="rover" connected senders={senders} onError={vi.fn()} onRemove={vi.fn()} />
    );
    const { rerender } = render(base({}));
    const update = (senders: Senders) => rerender(base(senders));
    const card = within(diffDriveCard('rover'));
    const forward = () => card.getByRole('slider', { name: '差動二輪 rover の前進の速さ' });
    fireEvent.change(forward(), { target: { value: '0.2' } });

    update({ '/diff_drives/rover/cmd_vel': ['/safety_controller'] });

    expect(forward()).toBeDisabled();
    expect(forward()).toHaveValue('0');
    expect(card.getByRole('slider', { name: '差動二輪 rover の曲がる速さ' })).toBeDisabled();
    expect(card.getByRole('button', { name: '差動二輪 rover を止める' })).toBeDisabled();
    expect(card.getByText(/安全制御がこの入力トピックへ送っています/)).toBeInTheDocument();
    // The held command is no longer sent over the controller's.
    const sent = client.published.length;
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(client.published.length).toBe(sent);

    update({ '/diff_drives/rover/cmd_vel': ['/my_stopper', '/rosbridge_websocket'] });
    expect(forward()).toBeDisabled();
    expect(card.getByText(/^\/my_stopperがこの入力トピックへ送っています/)).toBeInTheDocument();

    update({ '/diff_drives/rover/cmd_vel': ['/rosbridge_websocket'] });
    expect(forward()).toBeEnabled();
    expect(card.queryByText(/安全制御がこの入力トピックへ送っています/)).not.toBeInTheDocument();
  });

  it('shows the odometry of a differential drive base next to where it really is', async () => {
    const { client } = renderCard(Rover, 'rover');
    const card = within(diffDriveCard('rover'));
    const odometry = (x: number, y: number, yawDegrees: number) => {
      const half = (yawDegrees * Math.PI) / 360;
      return {
        header: { stamp: { sec: 1, nanosec: 0 }, frame_id: 'rover_odom' },
        child_frame_id: 'rover_base_link',
        pose: {
          pose: { position: { x, y, z: 0 }, orientation: { x: 0, y: 0, z: Math.sin(half), w: Math.cos(half) } },
          covariance: [],
        },
        twist: { twist: { linear: { x: 0.2, y: 0, z: 0 }, angular: { x: 0, y: 0, z: 0 } }, covariance: [] },
      };
    };

    act(() => client.emit('/diff_drives/rover/odom', odometry(1.0, 0, 0)));
    act(() => client.emit('/diff_drives/rover/ground_truth', odometry(0.96, -0.28, -16.26)));
    act(() =>
      client.emit('/diff_drives/rover/joint_states', {
        header: { stamp: { sec: 1, nanosec: 0 }, frame_id: '' },
        name: ['rover_left_wheel_joint', 'rover_right_wheel_joint'],
        position: [20, 20],
        velocity: [4, 4],
        effort: [],
      }),
    );
    expect(card.getByTestId('diff-odom-rover')).toHaveTextContent('x 1.000 m・y 0.000 m・向き 0.0°');
    expect(card.getByTestId('diff-truth-rover')).toHaveTextContent('x 0.960 m・y -0.280 m・向き -16.3°');
    expect(card.getByTestId('diff-error-rover')).toHaveTextContent('ずれ 0.283 m・向き 16.3°');
    expect(card.getByTestId('diff-twist-rover')).toHaveTextContent('前進 0.20 m/s・曲がる 0.00 rad/s');
    expect(card.getByTestId('diff-wheels-rover')).toHaveTextContent('左 4.00 rad/s・右 4.00 rad/s');
    expect(card.getByTestId('diff-frames-rover')).toHaveTextContent('rover_odom → rover_base_link');
    expect(card.getByRole('img', { name: '差動二輪 rover の走った跡' })).toBeInTheDocument();

    fireEvent.change(card.getByRole('slider', { name: '差動二輪 rover の右車輪の滑り' }), { target: { value: '20' } });
    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith('/diff_drives/rover', 'slip', 0.2));

    client.services.set('/diff_drives/rover/reset', () => ({ success: true, message: 'back at the origin' }));
    fireEvent.click(card.getByRole('button', { name: '差動二輪 rover の位置を戻す' }));
    await waitFor(() =>
      expect(client.callService).toHaveBeenCalledWith('/diff_drives/rover/reset', 'std_srvs/srv/Trigger', {}),
    );
  });

  it('drives a differential drive base on the topic it was rewired to, from the slip the node has', async () => {
    const client = new FakeRosClient();
    client.params.set('/diff_drives/rover:topic', '/my_cmd_vel');
    client.params.set('/diff_drives/rover:slip', 0.1);
    renderCard(Rover, 'rover', { client });
    const card = within(diffDriveCard('rover'));
    await waitFor(() => expect(card.getByText('/my_cmd_vel')).toBeInTheDocument());
    await waitFor(() => expect(card.getByRole('slider', { name: '差動二輪 rover の右車輪の滑り' })).toHaveValue('10'));

    fireEvent.change(card.getByRole('slider', { name: '差動二輪 rover の前進の速さ' }), { target: { value: '-0.3' } });
    expect(client.published.at(-1)).toMatchObject({ topic: '/my_cmd_vel', message: { linear: { x: -0.3 } } });
    fireEvent.click(card.getByRole('button', { name: '差動二輪 rover を止める' }));
  });
});
