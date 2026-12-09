import { expect, test } from './fixtures';

// A switch and an LED only talk to each other once they use the same topic name.

test('a switch lights an LED once the LED listens to the switch topic', async ({ kairos }) => {
  await kairos.addDevice('switch', 'door');
  await kairos.addDevice('led', 'desk');
  const lamp = kairos.led('desk').getByTestId('led-state');
  await expect(kairos.graph).toContainText('/switches/door/pressed');
  await expect(kairos.graph).toContainText('/leds/desk/on');

  await kairos.button('スイッチ door を押す').click();
  await expect(kairos.switch('door').getByTestId('switch-state')).toHaveText('受信値: true');
  await expect(lamp).toHaveText('消灯');

  await kairos.button('LED desk の結線を変更').click();
  await kairos.label('LED desk の入力トピック').fill('/switches/door/pressed');
  await kairos.led('desk').getByRole('button', { name: '適用', exact: true }).click();
  await expect(lamp).toHaveText('点灯');
  await expect(kairos.graph).not.toContainText('/leds/desk/on');

  await kairos.button('スイッチ door を押す').click();
  await expect(lamp).toHaveText('消灯');

  await kairos.button('LED desk を削除').click();
  await kairos.button('スイッチ door を削除').click();
  await expect(kairos.graph).not.toContainText('/switches/door');
});

test('a switch remapped to /emergency_stop becomes an emergency stop button', async ({ kairos }) => {
  await kairos.addDevice('switch', 'estop');
  await kairos.button('スイッチ estop の結線を変更').click();
  await kairos.label('スイッチ estop の出力トピック').fill('/emergency_stop');
  await kairos.switch('estop').getByRole('button', { name: '適用', exact: true }).click();
  await expect(kairos.switch('estop').getByTestId('switch-state')).toHaveText('受信値: false');
  await expect(kairos.motorMotion('main')).toHaveText('前進');

  await kairos.button('スイッチ estop を押す').click();
  await expect(kairos.motorMotion('main')).toHaveText('停止');

  await kairos.button('スイッチ estop を押す').click();
  await expect(kairos.motorMotion('main')).toHaveText('前進');
});
