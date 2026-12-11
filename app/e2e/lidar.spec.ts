import { expect, test } from './fixtures';

// A 2D LiDAR sends sensor_msgs/LaserScan: 360 ranges, one per degree, drawn as points.

test('a LiDAR scans its room, sees the pillar move, and cannot reach the corners', async ({ kairos }) => {
  await kairos.addDevice('lidar', 'top');
  const card = kairos.lidar('top');
  const front = card.getByTestId('lidar-front-top');
  const summary = card.getByTestId('lidar-summary-top');
  const points = card.getByRole('img', { name: 'LiDAR top が測った点' }).locator('.scan-point');
  await expect(kairos.graph).toContainText('/lidars/top/scan');
  await expect(kairos.graph).toContainText('sensor_msgs/msg/LaserScan');

  // The pillar starts 1 m ahead: its near side is 0.75 m away.
  await expect(front).toHaveText('0.750 m');
  await expect(summary).toContainText('360 本・角度の刻み 1.00°（0.0175 rad）');
  await expect(summary).toContainText('測れる距離 0.12〜3.50 m');
  // Three beams towards each of the four corners are past range_max: inf, sent as null.
  await expect(summary).toContainText('範囲外 12 本（null）');
  await expect(summary).toContainText('top_laser');
  await expect(points).toHaveCount(348);

  await kairos.setRange('LiDAR top の障害物の向き', 90);
  await expect(front).toHaveText('3.000 m');

  await kairos.setRange('LiDAR top の障害物の向き', 0);
  await kairos.setRange('LiDAR top の障害物までの距離', 1.5);
  await expect(front).toHaveText('1.250 m');
});
