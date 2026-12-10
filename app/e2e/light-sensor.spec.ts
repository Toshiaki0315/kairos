import { expect, test } from './fixtures';

// A light sensor, a converter in "at or below" mode and an LED: the lamp that turns on when it gets dark.

test('a light sensor wired through a converter lights an LED when it gets dark', async ({ kairos }) => {
  await kairos.addDevice('light_sensor', 'window');
  await kairos.addDevice('converter', 'dark');
  await kairos.addDevice('led', 'desk');
  const sensor = kairos.lightSensor('window');
  const converter = kairos.converter('dark');
  const lamp = kairos.led('desk').getByTestId('led-state');
  await expect(kairos.graph).toContainText('/light_sensors/window/illuminance');
  await expect(sensor.getByTestId('measured-illuminance-window')).toHaveText('500 lx');

  await converter.getByLabel('変換ノード dark の条件', { exact: true }).selectOption('below');
  await converter.getByLabel('変換ノード dark のしきい値', { exact: true }).fill('100');
  await converter.getByRole('button', { name: 'しきい値を設定', exact: true }).click();
  await kairos.remap(converter, '変換ノード dark の入力トピックを変更', '変換ノード dark の入力トピック', '/light_sensors/window/illuminance');
  await kairos.remap(converter, '変換ノード dark の出力トピックを変更', '変換ノード dark の出力トピック', '/leds/desk/on');
  await expect(lamp).toHaveText('消灯');

  await kairos.setRange('照度センサー window の明るさ', 50);
  await expect(sensor.getByTestId('measured-illuminance-window')).toHaveText('50 lx');
  await expect(lamp).toHaveText('点灯');

  await kairos.setRange('照度センサー window の明るさ', 500);
  await expect(lamp).toHaveText('消灯');
});
