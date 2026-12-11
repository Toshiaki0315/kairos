import { expect, test } from './fixtures';

// An LED lights up in the color picked for it, and a color sensor wired to its light sees it.

test('a color sensor sees the object in front of it, or the light of the LED it is wired to', async ({ kairos }) => {
  await kairos.addDevice('switch', 'door');
  await kairos.addDevice('led', 'desk');
  await kairos.addDevice('color_sensor', 'eye');
  const led = kairos.led('desk');
  const sensor = kairos.colorSensor('eye');
  const seen = sensor.getByTestId('measured-color-eye');
  await expect(kairos.graph).toContainText('/leds/desk/light');
  await expect(kairos.graph).toContainText('std_msgs/msg/ColorRGBA');

  // Nothing wired: it sees the object in front of it.
  await expect(seen).toHaveText('白（white）');
  await kairos.label('カラーセンサー eye の前にある物の色').selectOption('green');
  await expect(seen).toHaveText('緑（green）');
  await expect(sensor.getByTestId('measured-rgb-eye')).toContainText('r 0.00・g 1.00・b 0.00');

  // Wired to an LED that is off: no light, black.
  await kairos.remap(sensor, 'カラーセンサー eye の入力トピックを変更', 'カラーセンサー eye の入力トピック', '/leds/desk/light');
  await expect(seen).toHaveText('黒（black）');

  await kairos.remap(led, 'LED desk の結線を変更', 'LED desk の入力トピック', '/switches/door/pressed');
  await kairos.button('スイッチ door を押す').click();
  await expect(led.getByTestId('led-state')).toHaveText('点灯');
  await expect(led.getByTestId('led-lamp')).toHaveAttribute('data-color', 'red');
  await expect(seen).toHaveText('赤（red）');

  await kairos.label('LED desk の色').selectOption('orange');
  await expect(led.getByTestId('led-lamp')).toHaveAttribute('data-color', 'orange');
  await expect(seen).toHaveText('オレンジ（orange）');
  await expect(sensor.getByTestId('measured-rgb-eye')).toContainText('r 1.00・g 0.50・b 0.00');
});
