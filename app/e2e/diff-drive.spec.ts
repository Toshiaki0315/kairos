import { expect, test } from './fixtures';

// A differential drive base is driven by geometry_msgs/Twist and sends nav_msgs/Odometry: where
// its wheels say it is. When a wheel slips, that drifts from where it really is.

test('a differential drive base is driven by the safety controller, or by hand without it, and its odometry drifts when a wheel slips', async ({ kairos }) => {
  await kairos.addDevice('diff_drive', 'rover');
  const card = kairos.diffDrive('rover');
  const odom = card.getByTestId('diff-odom-rover');
  const error = card.getByTestId('diff-error-rover');
  await expect(kairos.graph).toContainText('/diff_drives/rover/odom');
  await expect(kairos.graph).toContainText('nav_msgs/msg/Odometry');

  // The safety controller finds the base and drives it like the motors (front sensor 50 cm: clear).
  await expect(card.getByTestId('diff-twist-rover')).toHaveText('前進 0.50 m/s・曲がる 0.00 rad/s');
  await expect(card.getByText(/安全制御がこの入力トピックへ送っています/)).toBeVisible();
  await expect(card.getByRole('slider', { name: '差動二輪 rover の前進の速さ' })).toBeDisabled();

  // Without the controller, the base is driven by hand.
  await kairos.button('安全制御を停止').click();
  await expect(card.getByRole('slider', { name: '差動二輪 rover の前進の速さ' })).toBeEnabled();
  await expect(card.getByTestId('diff-twist-rover')).toHaveText('前進 0.00 m/s・曲がる 0.00 rad/s');
  await kairos.button('差動二輪 rover の位置を戻す').click();
  await expect(odom).toHaveText('x 0.000 m・y 0.000 m・向き 0.0°');

  // Straight ahead: both wheels at 0.3 / 0.05 = 6 rad/s, and the odometry matches the truth.
  await kairos.setRange('差動二輪 rover の前進の速さ', 0.3);
  await expect(card.getByTestId('diff-wheels-rover')).toHaveText('車輪 左 6.00 rad/s・右 6.00 rad/s');
  await expect(card.getByTestId('diff-twist-rover')).toHaveText('前進 0.30 m/s・曲がる 0.00 rad/s');
  await expect(odom).toHaveText(/^x 0\.[3-9]\d\d m・y 0\.000 m・向き 0\.0°$/);
  await expect(error).toHaveText('オドメトリの誤差: ずれ 0.000 m・向き 0.0°');

  // Stopping: the base stays where it is.
  await kairos.button('差動二輪 rover を止める').click();
  await expect(card.getByTestId('diff-twist-rover')).toHaveText('前進 0.00 m/s・曲がる 0.00 rad/s');
  const stopped = await odom.textContent();
  await kairos.page.waitForTimeout(700);
  await expect(odom).toHaveText(stopped ?? '');

  // The tf tab sees the odometry frame and the base on it.
  const panel = await kairos.openTab('座標系 (tf)');
  await expect(panel.getByRole('list', { name: '座標系の木' }).getByRole('listitem')).toHaveText(['rover_odom', 'rover_base_link']);

  // A slipping right wheel: the wheels still count a straight line, but the base turns right.
  await kairos.setRange('差動二輪 rover の右車輪の滑り', 30);
  await kairos.setRange('差動二輪 rover の前進の速さ', 0.5);
  await expect(card.getByTestId('diff-truth-rover')).toHaveText(/向き -\d/);
  await expect(error).toHaveText(/ずれ 0\.(0[5-9]|[1-9])\d* m/);
  await expect(odom).toContainText('y 0.000 m・向き 0.0°');
  await kairos.button('差動二輪 rover を止める').click();

  // Back to the origin.
  await kairos.button('差動二輪 rover の位置を戻す').click();
  await expect(odom).toHaveText('x 0.000 m・y 0.000 m・向き 0.0°');
  await expect(card.getByTestId('diff-truth-rover')).toHaveText('x 0.000 m・y 0.000 m・向き 0.0°');
});
