import { expect, test } from './fixtures';

// A BLDC motor is commanded a velocity (std_msgs/Float64) and says in sensor_msgs/JointState how
// fast it measures itself turning. The two are separate topics and differ while it speeds up.

test('a BLDC motor follows its velocity command no faster than its acceleration limit', async ({ kairos }) => {
  await kairos.addDevice('bldc_motor', 'wheel');
  const card = kairos.bldcMotor('wheel');
  const command = card.getByTestId('bldc-command-wheel');
  const velocity = card.getByTestId('bldc-velocity-wheel');
  const gap = card.getByTestId('bldc-gap-wheel');
  await expect(kairos.graph).toContainText('/bldc_motors/wheel/joint_states');
  await expect(kairos.graph).toContainText('sensor_msgs/msg/JointState');
  await expect(velocity).toHaveText('0.00 rad/s（0 rpm）');

  // At the default 20 rad/s², 60 rad/s takes 3 s: the command arrives long before the state.
  await kairos.setRange('BLDC モーター wheel の指令', 60);
  await expect(command).toHaveText('60.00 rad/s（573 rpm）');
  await expect(gap).toContainText('指令まであと');
  await expect(gap).toHaveText('指令どおり', { timeout: 10_000 });
  await expect(velocity).toHaveText('60.00 rad/s（573 rpm）');
  await expect(card.getByTestId('bldc-position-wheel')).toContainText('wheel_joint');

  // A higher limit stops it quickly.
  await kairos.setRange('BLDC モーター wheel の加速の上限', 500);
  await kairos.button('BLDC モーター wheel を止める').click();
  await expect(command).toHaveText('0.00 rad/s（0 rpm）');
  await expect(velocity).toHaveText('0.00 rad/s（0 rpm）');
});
