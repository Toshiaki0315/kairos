import { expect, test } from './fixtures';

// Output devices follow whatever topic they are wired to.

test('a servo wired to the distance sensor turns with the slider', async ({ kairos }) => {
  await kairos.addDevice('servo', 'arm');
  const angle = kairos.servo('arm').getByTestId('servo-angle');
  await expect(angle).toHaveText('角度: — （待機中は 90°）');

  await kairos.remap(kairos.servo('arm'), 'サーボ arm の結線を変更', 'サーボ arm の入力トピック', '/sensors/front/distance');
  await expect(angle).toHaveText('角度: 50°');
  await expect(kairos.graph).not.toContainText('/servos/arm/angle');

  await kairos.setRange('距離センサー front', 30);
  await expect(angle).toHaveText('角度: 30°');
});

test('a buzzer wired to a switch sounds while the switch is pressed', async ({ kairos }) => {
  await kairos.addDevice('switch', 'door');
  await kairos.addDevice('buzzer', 'bell');
  const state = kairos.buzzer('bell').getByTestId('buzzer-state');

  await kairos.remap(kairos.buzzer('bell'), 'ブザー bell の結線を変更', 'ブザー bell の入力トピック', '/switches/door/pressed');
  await expect(state).toHaveText('静か');

  await kairos.button('スイッチ door を押す').click();
  await expect(state).toHaveText('鳴っている（ピー）');

  await kairos.button('スイッチ door を押す').click();
  await expect(state).toHaveText('静か');
});
