import { expect, test } from './fixtures';

// A stepper motor turns the steps it is sent (std_msgs/Int32) and says in sensor_msgs/JointState
// the angle it has counted to.

test('a stepper motor turns the steps it is sent and counts its angle', async ({ kairos }) => {
  await kairos.addDevice('stepper', 'table');
  const card = kairos.stepper('table');
  const position = card.getByTestId('stepper-position-table');
  const velocity = card.getByTestId('stepper-velocity-table');
  await expect(kairos.graph).toContainText('/steppers/table/joint_states');
  await expect(kairos.graph).toContainText('sensor_msgs/msg/JointState');
  await expect(position).toHaveText('0.0°（0.0000 rad）＝ 0 ステップ');

  // A quarter turn at 100 steps/s takes half a second.
  await kairos.button('ステッピングモーター table に +50 ステップ送る').click();
  await expect(velocity).toContainText('3.14 rad/s（180.0°/s）');
  await expect(position).toHaveText('90.0°（1.5708 rad）＝ 50 ステップ');
  await expect(velocity).toContainText('0.00 rad/s');
  await expect(velocity).toContainText('table_joint');

  // Faster, and back past zero.
  await kairos.setRange('ステッピングモーター table の速さ', 1000);
  await kairos.button('ステッピングモーター table に -200 ステップ送る').click();
  await kairos.button('ステッピングモーター table に -1 ステップ送る').click();
  await expect(position).toHaveText('-271.8°（-4.7438 rad）＝ -151 ステップ');
});
