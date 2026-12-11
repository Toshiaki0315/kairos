import { expect, test } from './fixtures';

// An IMU sends sensor_msgs/Imu: its attitude as a quaternion, how fast it turns and what it feels.

test('an IMU turns to the attitude it is given and sends it as a quaternion', async ({ kairos }) => {
  await kairos.addDevice('imu', 'body');
  const card = kairos.imu('body');
  const attitude = card.getByTestId('imu-attitude-body');
  await expect(kairos.graph).toContainText('/imus/body/data');
  await expect(kairos.graph).toContainText('sensor_msgs/msg/Imu');

  // Level: no turn, and the accelerometer feels only gravity along z.
  await expect(attitude).toHaveText('ロール 0.0°・ピッチ 0.0°・ヨー 0.0°');
  await expect(card.getByTestId('imu-orientation-body')).toContainText('x 0.0000・y 0.0000・z 0.0000・w 1.0000');
  await expect(card.getByTestId('imu-acceleration-body')).toContainText('x 0.00・y 0.00・z 9.81 m/s²');
  await expect(card.getByTestId('imu-covariance-body')).toContainText('body_imu');

  await kairos.setRange('IMU body のロール', 90);
  // On its way it turns about x at 90°/s.
  await expect(card.getByTestId('imu-angular-body')).toContainText('x 1.57');
  await expect(attitude).toHaveText('ロール 90.0°・ピッチ 0.0°・ヨー 0.0°');
  await expect(card.getByTestId('imu-orientation-body')).toContainText('x 0.7071・y 0.0000・z 0.0000・w 0.7071');
  await expect(card.getByTestId('imu-acceleration-body')).toContainText('x 0.00・y 9.81・z 0.00 m/s²');
  await expect(card.getByTestId('imu-angular-body')).toContainText('x 0.00・y 0.00・z 0.00 rad/s');

  await kairos.setRange('IMU body のヨー', 45);
  await expect(attitude).toHaveText('ロール 90.0°・ピッチ 0.0°・ヨー 45.0°');
});
