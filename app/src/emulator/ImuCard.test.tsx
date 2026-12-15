// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FakeRosClient } from '../ros/testing/FakeRosClient';
import { ImuCard } from './ImuCard';
import { renderCard } from './testing/renderCard';

const imuCard = (name: string) => screen.getByRole('region', { name: `IMU ${name}` });

describe('ImuCard', () => {
  it('tilts an IMU through its roll, pitch and yaw, and shows the Imu it sends', async () => {
    const { client } = renderCard(ImuCard, 'body');
    const card = within(imuCard('body'));
    expect(card.getByTestId('imu-attitude-body')).toHaveTextContent('—');
    expect(card.getByText('/imus/body/data')).toBeInTheDocument();

    fireEvent.change(card.getByRole('slider', { name: 'IMU body のロール' }), { target: { value: '30' } });
    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith('/imus/body', 'roll', 30));
    expect(card.getByText('30°')).toBeInTheDocument();
    fireEvent.change(card.getByRole('slider', { name: 'IMU body のピッチ' }), { target: { value: '-20' } });
    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith('/imus/body', 'pitch', -20));
    fireEvent.change(card.getByRole('slider', { name: 'IMU body のヨー' }), { target: { value: '90' } });
    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith('/imus/body', 'yaw', 90));

    const diagonal = (v: number) => [v, 0, 0, 0, v, 0, 0, 0, v];
    act(() =>
      client.emit('/imus/body/data', {
        header: { stamp: { sec: 1, nanosec: 0 }, frame_id: 'body_imu' },
        // Halfway through the turn: roll 30° and turning about x at 90°/s.
        orientation: { x: 0.2588, y: 0, z: 0, w: 0.9659 },
        orientation_covariance: diagonal(0.0012),
        angular_velocity: { x: 1.5708, y: 0, z: 0 },
        angular_velocity_covariance: diagonal(0.0004),
        linear_acceleration: { x: 0, y: 4.9033, z: 8.4927 },
        linear_acceleration_covariance: diagonal(0.01),
      }),
    );
    expect(card.getByTestId('imu-attitude-body')).toHaveTextContent('ロール 30.0°・ピッチ 0.0°・ヨー 0.0°');
    expect(card.getByTestId('imu-orientation-body')).toHaveTextContent('x 0.2588・y 0.0000・z 0.0000・w 0.9659');
    expect(card.getByTestId('imu-angular-body')).toHaveTextContent('x 1.57・y 0.00・z 0.00 rad/s');
    expect(card.getByTestId('imu-acceleration-body')).toHaveTextContent('x 0.00・y 4.90・z 8.49 m/s²');
    expect(card.getByTestId('imu-covariance-body')).toHaveTextContent('向き 0.0012・角速度 0.0004・加速度 0.0100');
    expect(card.getByTestId('imu-covariance-body')).toHaveTextContent('body_imu');
  });

  it('starts the IMU sliders from the attitude the node already has', async () => {
    const client = new FakeRosClient();
    client.params.set('/imus/body:roll', 15);
    client.params.set('/imus/body:pitch', -45);
    client.params.set('/imus/body:yaw', 170);
    renderCard(ImuCard, 'body', { client });

    await waitFor(() => expect(screen.getByRole('slider', { name: 'IMU body のロール' })).toHaveValue('15'));
    expect(screen.getByRole('slider', { name: 'IMU body のピッチ' })).toHaveValue('-45');
    expect(screen.getByRole('slider', { name: 'IMU body のヨー' })).toHaveValue('170');
  });
});
