import { expect, test } from './fixtures';

// A linear actuator slides its rod to the position it is sent (std_msgs/Float64, metres). Its
// joint is prismatic: JointState gives a length, and on /tf the rod frame slides along x.

test('a linear actuator slides its rod out and back, and its rod frame moves along x', async ({ kairos }) => {
  await kairos.addDevice('linear_actuator', 'lift');
  const card = kairos.linearActuator('lift');
  const command = card.getByTestId('linear-command-lift');
  const position = card.getByTestId('linear-position-lift');
  const gap = card.getByTestId('linear-gap-lift');
  await expect(kairos.graph).toContainText('/linear_actuators/lift/joint_states');
  await expect(kairos.graph).toContainText('sensor_msgs/msg/JointState');
  await expect(position).toHaveText('0.0 mm（0.0000 m）');

  // At the default 20 mm/s, 40 mm takes 2 s: the command arrives long before the rod.
  await kairos.setRange('リニアアクチュエーター lift の目標位置', 40);
  await expect(command).toHaveText('40.0 mm（0.0400 m）');
  await expect(card.getByTestId('linear-velocity-lift')).toContainText('速度 20.0 mm/s');
  await expect(gap).toContainText('目標まであと');
  await expect(gap).toHaveText('目標どおり', { timeout: 10_000 });
  await expect(position).toHaveText('40.0 mm（0.0400 m）');
  await expect(card.getByTestId('linear-frames-lift')).toHaveText('座標系 base → lift_body → lift_rod（x = 40.0 mm）');

  // The tf tab sees the rod 4 cm along the x axis of the base.
  const panel = await kairos.openTab('座標系 (tf)');
  await expect(panel.getByRole('list', { name: '座標系の木' }).getByRole('listitem')).toHaveText(['base', 'lift_body', 'lift_rod']);
  await panel.getByRole('combobox', { name: '基準の座標系' }).selectOption('base');
  await panel.getByRole('combobox', { name: '見る座標系' }).selectOption('lift_rod');
  await expect(panel.getByTestId('tf-x')).toHaveText('x: 0.040 m');
  await expect(panel.getByTestId('tf-y')).toHaveText('y: 0.000 m');
  await expect(panel.getByTestId('tf-yaw')).toHaveText('向き: 0.0°');

  // Faster, and all the way back in.
  await kairos.setRange('リニアアクチュエーター lift の速さ', 100);
  await kairos.button('リニアアクチュエーター lift を縮めきる').click();
  await expect(command).toHaveText('0.0 mm（0.0000 m）');
  await expect(position).toHaveText('0.0 mm（0.0000 m）');
  await expect(panel.getByTestId('tf-x')).toHaveText('x: 0.000 m');
});
