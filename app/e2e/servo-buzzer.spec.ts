import { expect, test } from './fixtures';

// Output devices follow whatever topic they are wired to.

test('a servo wired to the distance sensor turns with the slider', async ({ kairos }) => {
  await kairos.addDevice('servo', 'arm');
  const command = kairos.servo('arm').getByTestId('servo-command');
  const angle = kairos.servo('arm').getByTestId('servo-angle');
  // Nobody commands the servo yet, and it reports that its arm is centred.
  await expect(command).toHaveText('指令: —');
  await expect(angle).toHaveText('実際の角度: 90°');
  await expect(kairos.graph).toContainText('/servos/arm/position');

  await kairos.remap(kairos.servo('arm'), 'サーボ arm の結線を変更', 'サーボ arm の入力トピック', '/sensors/front/distance');
  await expect(command).toHaveText('指令: 50.0°');
  await expect(angle).toHaveText('実際の角度: 50°');
  await expect(kairos.graph).not.toContainText('/servos/arm/angle');

  await kairos.setRange('距離センサー front の距離', 30);
  await expect(angle).toHaveText('実際の角度: 30°');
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

test('a buzzer can be heard once its sound is switched on', async ({ kairos }) => {
  await kairos.addDevice('switch', 'door');
  await kairos.addDevice('buzzer', 'bell');
  const buzzer = kairos.buzzer('bell');
  const sound = buzzer.getByRole('checkbox', { name: 'ブザー bell の音を出す', exact: true });
  await kairos.remap(buzzer, 'ブザー bell の結線を変更', 'ブザー bell の入力トピック', '/switches/door/pressed');
  await expect(sound).not.toBeChecked();

  // Whether a tone really plays depends on the machine; here the switch must work without errors.
  await sound.check();
  await kairos.button('スイッチ door を押す').click();
  await expect(buzzer.getByTestId('buzzer-state')).toHaveText('鳴っている（ピー）');
  await expect(sound.or(buzzer.getByText('この環境では音を出せません'))).toBeVisible();

  await sound.uncheck();
  await expect(sound).not.toBeChecked();
  await expect(buzzer.getByTestId('buzzer-state')).toHaveText('鳴っている（ピー）');
});

test('a converter in "at or below" mode makes a parking sensor out of the distance sensor and a buzzer', async ({
  kairos,
}) => {
  await kairos.addDevice('converter', 'near');
  await kairos.addDevice('buzzer', 'beep');
  const converter = kairos.converter('near');
  const state = kairos.buzzer('beep').getByTestId('buzzer-state');

  await converter.getByLabel('変換ノード near の条件', { exact: true }).selectOption('below');
  await converter.getByLabel('変換ノード near のしきい値', { exact: true }).fill('20');
  await converter.getByRole('button', { name: 'しきい値を設定', exact: true }).click();
  await expect(converter.getByTestId('converter-rule')).toContainText('入力 <= 20 → true');

  await kairos.remap(converter, '変換ノード near の入力トピックを変更', '変換ノード near の入力トピック', '/sensors/front/distance');
  await kairos.remap(converter, '変換ノード near の出力トピックを変更', '変換ノード near の出力トピック', '/buzzers/beep/on');
  await expect(state).toHaveText('静か');

  await kairos.setRange('距離センサー front の距離', 15);
  await expect(state).toHaveText('鳴っている（ピー）');

  await kairos.setRange('距離センサー front の距離', 50);
  await expect(state).toHaveText('静か');
});
