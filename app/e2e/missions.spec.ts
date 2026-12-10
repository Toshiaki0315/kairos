import { expect, test } from './fixtures';

test('adding a sensor completes the first mission, and the record survives a reload', async ({ kairos }) => {
  await kairos.openMissions();
  await expect(kairos.mission).toContainText('挑戦中');

  await kairos.label('種類').selectOption('sensor');
  await kairos.label('名前').fill('rear');
  await kairos.button('追加').click();

  await expect(kairos.mission).toContainText('達成！');
  await expect(kairos.mission).toContainText('DDS の自動発見');
  await expect(kairos.missions).toContainText('達成 1 / 7');

  await kairos.page.reload();
  await kairos.waitUntilReady();
  await kairos.button('Sandbox / 自由実験モード').click();
  await expect(kairos.missions).toContainText('達成 1 / 7');
});

test('an emergency stop on a clear road completes the emergency stop mission', async ({ kairos }) => {
  await kairos.openMissions();
  await kairos.selectMission('非常停止をかける');

  await kairos.openInjector();
  await kairos.label('トピック名').fill('/emergency_stop');
  await kairos.label('メッセージ型').selectOption('std_msgs/msg/Bool');
  await kairos.label('data').check();
  await kairos.button('単発送信').click();

  await expect(kairos.mission).toContainText('達成！');
  await expect(kairos.motorMotion('main')).toHaveText('停止');
});

test('driving the motor by hand after killing the controller completes that mission', async ({ kairos }) => {
  await kairos.openMissions();
  await kairos.selectMission('制御ノードなしで動かす');

  await kairos.button('安全制御を停止').click();
  await expect(kairos.motorMotion('main')).toHaveText('信号なし');
  await expect(kairos.mission).toContainText('挑戦中');

  await kairos.openInjector();
  await kairos.label('トピック名').fill('/motors/main/cmd_vel');
  await kairos.label('メッセージ型').selectOption('geometry_msgs/msg/Twist');
  await kairos.setRange('linear.x', 0.3);
  await kairos.label('送信レート').selectOption('10');
  await kairos.button('連続送信').click();

  await expect(kairos.mission).toContainText('達成！');
  await kairos.button('停止').click();
});

test('wiring an LED to a pressed switch completes the switch mission', async ({ kairos }) => {
  await kairos.openMissions();
  await kairos.selectMission('スイッチで LED を点ける');
  await kairos.addDevice('switch', 'door');
  await kairos.addDevice('led', 'desk');

  await kairos.button('スイッチ door を押す').click();
  await expect(kairos.switch('door').getByTestId('switch-state')).toHaveText('受信値: true');
  await expect(kairos.mission).toContainText('挑戦中');

  await kairos.remap(kairos.led('desk'), 'LED desk の結線を変更', 'LED desk の入力トピック', '/switches/door/pressed');
  await expect(kairos.led('desk').getByTestId('led-state')).toHaveText('点灯');
  await expect(kairos.mission).toContainText('達成！');
  await expect(kairos.mission).toContainText('Pub/Sub');
});

test('a thermometer, a converter and an LED wired in a row complete the heat lamp mission', async ({ kairos }) => {
  await kairos.openMissions();
  await kairos.selectMission('暑くなったらランプを点ける');
  await kairos.addDevice('thermometer', 'room');
  await kairos.addDevice('converter', 'hot');
  await kairos.addDevice('led', 'desk');
  const converter = kairos.converter('hot');

  await kairos.remap(converter, '変換ノード hot の入力トピックを変更', '変換ノード hot の入力トピック', '/thermometers/room/temperature');
  await kairos.remap(converter, '変換ノード hot の出力トピックを変更', '変換ノード hot の出力トピック', '/leds/desk/on');
  await expect(converter.getByTestId('converter-output')).toHaveText('出力: false');
  await expect(kairos.mission).toContainText('挑戦中');

  await kairos.setRange('温度センサー room の温度', 32);
  await expect(kairos.led('desk').getByTestId('led-state')).toHaveText('点灯');
  await expect(kairos.mission).toContainText('達成！');
});

test('the progress and the reset button stay on the first row of the mission bar', async ({ kairos }) => {
  await kairos.openMissions();
  const first = (await kairos.missions.getByRole('button', { name: /^1\. / }).boundingBox())!;
  const middle = (box: { y: number; height: number }) => box.y + box.height / 2;

  for (const item of [kairos.missions.getByText(/^達成 \d+ \/ \d+$/), kairos.button('記録を消す')]) {
    const box = (await item.boundingBox())!;
    expect(Math.abs(middle(box) - middle(first))).toBeLessThan(first.height / 2);
  }
});

test('entering mission mode refits the graph to its smaller area', async ({ kairos }) => {
  await kairos.openMissions();

  // fitView centres the graph: without a refit it stays where it was in the taller area.
  await expect(async () => {
    const area = (await kairos.graph.boundingBox())!;
    const boxes = await Promise.all(
      (await kairos.graph.locator('.react-flow__node').all()).map(async (node) => (await node.boundingBox())!),
    );
    const top = Math.min(...boxes.map((b) => b.y));
    const bottom = Math.max(...boxes.map((b) => b.y + b.height));
    expect(Math.abs((top + bottom) / 2 - (area.y + area.height / 2))).toBeLessThan(30);
    expect(top).toBeGreaterThanOrEqual(area.y);
    expect(bottom).toBeLessThanOrEqual(area.y + area.height);
  }).toPass({ timeout: 5_000 });
});
