import { expect, test } from './fixtures';

// A converter is the processing step in the middle: thermometer -> converter -> LED.

test('a converter between a thermometer and an LED lights the LED when it gets hot', async ({ kairos }) => {
  await kairos.addDevice('thermometer', 'room');
  await kairos.addDevice('converter', 'hot');
  await kairos.addDevice('led', 'desk');
  const converter = kairos.converter('hot');
  const lamp = kairos.led('desk').getByTestId('led-state');

  await kairos.remap(converter, '変換ノード hot の入力トピックを変更', '変換ノード hot の入力トピック', '/thermometers/room/temperature');
  await expect(converter.getByTestId('converter-input')).toHaveText('入力: 20.0');
  await expect(converter.getByTestId('converter-output')).toHaveText('出力: false');

  await kairos.remap(converter, '変換ノード hot の出力トピックを変更', '変換ノード hot の出力トピック', '/leds/desk/on');
  await expect(kairos.graph).not.toContainText('/converters/hot/output');
  await expect(lamp).toHaveText('消灯');

  await kairos.setRange('温度センサー room の温度', 35);
  await expect(kairos.thermometer('room').getByTestId('measured-temperature-room')).toHaveText('35.0 °C');
  await expect(lamp).toHaveText('点灯');

  await converter.getByLabel('変換ノード hot のしきい値', { exact: true }).fill('40');
  await converter.getByRole('button', { name: 'しきい値を設定', exact: true }).click();
  await expect(converter.getByTestId('converter-rule')).toContainText('入力 >= 40 → true');
  await expect(lamp).toHaveText('消灯');
});
