// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FakeRosClient } from '../ros/testing/FakeRosClient';
import { LidarCard } from './LidarCard';
import { renderCard } from './testing/renderCard';

const lidarCard = (name: string) => screen.getByRole('region', { name: `LiDAR ${name}` });

describe('LidarCard', () => {
  it('moves the obstacle a LiDAR sees, and draws the scan it sends as points', async () => {
    const { client } = renderCard(LidarCard, 'top');
    const card = within(lidarCard('top'));
    expect(card.getByTestId('lidar-summary-top')).toHaveTextContent('—');
    expect(card.getByText('/lidars/top/scan')).toBeInTheDocument();

    fireEvent.change(card.getByRole('slider', { name: 'LiDAR top の障害物の向き' }), { target: { value: '90' } });
    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith('/lidars/top', 'obstacle_angle', 90));
    expect(card.getByText('90°')).toBeInTheDocument();
    fireEvent.change(card.getByRole('slider', { name: 'LiDAR top の障害物までの距離' }), { target: { value: '1.5' } });
    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith('/lidars/top', 'obstacle_distance', 1.5));
    expect(card.getByText('1.50 m')).toBeInTheDocument();

    // Four beams, 90° apart from -180°: behind, right, front, left. The left one is out of range.
    act(() =>
      client.emit('/lidars/top/scan', {
        header: { stamp: { sec: 1, nanosec: 0 }, frame_id: 'top_laser' },
        angle_min: -Math.PI,
        angle_max: Math.PI / 2,
        angle_increment: Math.PI / 2,
        time_increment: 0.025,
        scan_time: 0.1,
        range_min: 0.12,
        range_max: 3.5,
        ranges: [3, 2, 0.75, null],
        intensities: [],
      }),
    );
    expect(card.getByTestId('lidar-summary-top')).toHaveTextContent('4 本・角度の刻み 90.00°（1.5708 rad）');
    expect(card.getByTestId('lidar-summary-top')).toHaveTextContent('測れる距離 0.12〜3.50 m');
    expect(card.getByTestId('lidar-summary-top')).toHaveTextContent('範囲外 1 本');
    expect(card.getByTestId('lidar-summary-top')).toHaveTextContent('top_laser');
    expect(card.getByTestId('lidar-front-top')).toHaveTextContent('0.750 m');
    const drawing = card.getByRole('img', { name: 'LiDAR top が測った点' });
    expect(drawing.querySelectorAll('.scan-point')).toHaveLength(3);
  });

  it('starts the LiDAR sliders from where the node has the obstacle', async () => {
    const client = new FakeRosClient();
    client.params.set('/lidars/top:obstacle_angle', -45);
    client.params.set('/lidars/top:obstacle_distance', 0.5);
    renderCard(LidarCard, 'top', { client });

    await waitFor(() => expect(screen.getByRole('slider', { name: 'LiDAR top の障害物の向き' })).toHaveValue('-45'));
    expect(screen.getByRole('slider', { name: 'LiDAR top の障害物までの距離' })).toHaveValue('0.5');
  });
});
