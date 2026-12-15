import { expect, test } from './fixtures';

// End-to-end scenarios against the real app and the real ROS 2 stack. Each test starts from the
// launch configuration: sensor front at 50 cm, motor main, /safety_controller with threshold 20 cm.

test('adding and removing devices updates the cards and the graph', async ({ kairos }) => {
  const addDevice = kairos.addDevice.bind(kairos);

  await addDevice('sensor', 'rear');
  await expect(kairos.sensor('rear')).toBeVisible();
  await expect(kairos.graph).toContainText('/sensors/rear/distance');

  await kairos.setRange('距離センサー rear の距離', 10);
  await expect(kairos.sensor('rear').getByTestId('measured-distance-rear')).toHaveText('10.0 cm');
  await expect(kairos.motorMotion('main')).toHaveText('停止');

  await addDevice('motor', 'left');
  await expect(kairos.motorMotion('left')).toHaveText('停止');
  await expect(kairos.graph).toContainText('/motors/left/cmd_vel');

  await kairos.button('距離センサー rear を削除').click();
  await expect(kairos.sensor('rear')).toHaveCount(0);
  await expect(kairos.graph).not.toContainText('/sensors/rear');
  await expect(kairos.motorMotion('main')).toHaveText('前進');
  await expect(kairos.motorMotion('left')).toHaveText('前進');

  await kairos.button('DC モーター left を削除').click();
  await expect(kairos.motor('left')).toHaveCount(0);
  await expect(kairos.graph).not.toContainText('/motors/left');
});

test('an emergency stop from the topic injector stops and releases the motor', async ({ kairos }) => {
  await kairos.openInjector();
  await kairos.label('トピック名').fill('/emergency_stop');
  await kairos.label('メッセージ型').selectOption('std_msgs/msg/Bool');

  await kairos.label('data').check();
  await kairos.button('単発送信').click();
  await expect(kairos.motorMotion('main')).toHaveText('停止');
  await expect(kairos.graph).toContainText('GUI 手動送信');

  await kairos.label('data').uncheck();
  await kairos.button('単発送信').click();
  await expect(kairos.motorMotion('main')).toHaveText('前進');
});

test('streaming to a motor topic warns about two publishers until the stream stops', async ({ kairos }) => {
  await kairos.openInjector();
  await kairos.label('トピック名').fill('/motors/main/cmd_vel');
  await kairos.label('メッセージ型').selectOption('geometry_msgs/msg/Twist');
  await kairos.setRange('linear.x', -0.5);
  await kairos.label('送信レート').selectOption('10');

  await kairos.button('連続送信').click();
  await expect(kairos.graph).toContainText('⚠ Publisher ×2');

  await kairos.button('停止').click();
  await expect(kairos.motorMotion('main')).toHaveText('前進');
  // The GUI releases its publisher after 2 s of silence and rosbridge drops it 1 s later.
  await expect(kairos.graph).not.toContainText('Publisher ×2', { timeout: 10_000 });
  await expect(kairos.graph).not.toContainText('GUI 手動送信', { timeout: 10_000 });
});

test('killing the safety controller leaves the motor without a signal, and the motor stops itself', async ({
  kairos,
}) => {
  const actualSpeed = kairos.motor('main').getByTestId('motor-actual-speed');
  await expect(actualSpeed).toHaveText('実際の速度: 0.50');

  await kairos.button('安全制御を停止').click();
  await expect(kairos.motorMotion('main')).toHaveText('信号なし');
  // The motor node's own watchdog (cmd_timeout 0.5 s), reported on /motors/main/speed.
  await expect(actualSpeed).toHaveText('実際の速度: 0.00');
  await expect(kairos.graph).not.toContainText('/safety_controller');

  await kairos.button('安全制御を起動').click();
  await expect(kairos.motorMotion('main')).toHaveText('前進');
  await expect(kairos.graph).toContainText('/safety_controller');
});

test('raising the threshold above the measured distance stops the motor', async ({ kairos }) => {
  await kairos.setRange('しきい値', 60);
  await expect(kairos.motorMotion('main')).toHaveText('停止');

  await kairos.setRange('しきい値', 20);
  await expect(kairos.motorMotion('main')).toHaveText('前進');
});

test('the controller keeps how long a reading counts as set on its card', async ({ kairos }) => {
  const slider = () => kairos.label('センサー値の有効時間');
  await expect(slider()).toHaveValue('1');
  await kairos.setRange('センサー値の有効時間', 2.5);
  await expect(kairos.controller).toContainText('2.5 秒');

  // Read back from the controller after a reload.
  await kairos.page.reload();
  await kairos.waitUntilReady();
  await expect(slider()).toHaveValue('2.5');

  // Put the default back for the tests that follow, which share the controller.
  await kairos.setRange('センサー値の有効時間', 1);
  await kairos.page.reload();
  await kairos.waitUntilReady();
  await expect(slider()).toHaveValue('1');
});

test('the motor keeps how long it goes on without commands as set on its card', async ({ kairos }) => {
  const label = 'DC モーター main の指令が途切れて止まるまでの時間';
  await expect(kairos.label(label)).toHaveValue('0.5');

  // Read back from the motor after a reload. The card shows the new value at once, before the
  // motor has it, and a reload that comes first takes the request with it: so set it again until
  // the motor gives it back. Each test starts with new motors, so nothing to put back.
  await expect(async () => {
    await kairos.setRange(label, 2);
    await expect(kairos.page.getByRole('region', { name: 'DC モーター main' })).toContainText('2.0 秒');
    await kairos.page.reload();
    await kairos.waitUntilReady();
    await expect(kairos.label(label)).toHaveValue('2', { timeout: 3000 });
  }).toPass({ timeout: 30_000 });
});

test('remapping the sensor cuts the wire until the controller listens to the new topic', async ({ kairos }) => {
  await kairos.button('距離センサー front の結線を変更').click();
  await kairos.label('距離センサー front の出力トピック').fill('/my_custom_distance');
  await kairos.sensor('front').getByRole('button', { name: '適用' }).click();
  await expect(kairos.motorMotion('main')).toHaveText('停止');
  await expect(kairos.graph).toContainText('/my_custom_distance');
  await expect(kairos.sensor('front').getByTestId('measured-distance-front')).toHaveText('50.0 cm');

  await kairos.button('安全制御の結線を変更').click();
  await kairos.label('追加の入力トピック').fill('/my_custom_distance');
  await kairos.button('結線を適用').click();
  await expect(kairos.motorMotion('main')).toHaveText('前進');
});
