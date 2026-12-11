import { expect, test } from './fixtures';

// An ultrasonic sensor sends sensor_msgs/Range: the range, and how it was measured.

test('an ultrasonic sensor sends a Range that the safety controller reads, and says when the obstacle is out of what it measures', async ({ kairos }) => {
  await kairos.addDevice('ultrasonic', 'rear');
  const card = kairos.ultrasonic('rear');
  const range = card.getByTestId('ultrasonic-range-rear');
  await expect(kairos.graph).toContainText('/ultrasonics/rear/range');
  await expect(kairos.graph).toContainText('sensor_msgs/msg/Range');

  await expect(range).toHaveText('1.000 m');
  const how = card.getByTestId('ultrasonic-how-rear');
  await expect(how).toContainText('超音波（ULTRASOUND）');
  await expect(how).toContainText('0.02〜4.00 m');
  await expect(how).toContainText('15°');
  await expect(how).toContainText('rear_ultrasonic');

  await kairos.setRange('超音波距離センサー rear の距離', 35);
  await expect(range).toHaveText('0.350 m');

  // The safety controller reads it too, in cm: 0.15 m is within its 20 cm threshold.
  await expect(kairos.motorMotion('main')).toHaveText('前進');
  await kairos.setRange('超音波距離センサー rear の距離', 15);
  await expect(kairos.motorMotion('main')).toHaveText('停止');
  // The controller's card lists what it reads, each in its own unit and in cm, and the nearest.
  const sonarRow = kairos.controller.getByRole('listitem', { name: '/ultrasonics/rear/range' });
  await expect(sonarRow).toContainText('Range');
  await expect(sonarRow).toContainText('0.150 m → 15.0 cm');
  await expect(sonarRow).toContainText('最も近い');
  await expect(kairos.controller.getByRole('listitem', { name: '/sensors/front/distance' })).toContainText('Float32');

  // Past max_range ROS sends +inf, which reaches the app as null.
  await kairos.setRange('超音波距離センサー rear の距離', 450);
  await expect(range).toHaveText('範囲外');
  await expect(card).toContainText('±inf');
  // +inf is nothing within reach: a clear path for the controller.
  await expect(kairos.motorMotion('main')).toHaveText('前進');

  await kairos.setRange('超音波距離センサー rear の距離', 120);
  await expect(range).toHaveText('1.200 m');
  await expect(card).not.toContainText('±inf');
});
