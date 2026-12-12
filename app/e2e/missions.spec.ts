import { chooseMenuItem, expect, test } from './fixtures';

test('adding a sensor completes the first mission, and the record survives a reload', async ({ kairos }) => {
  await kairos.openMissions();
  await expect(kairos.mission).toContainText('挑戦中');

  await kairos.label('種類').selectOption('sensor');
  await kairos.label('名前').fill('rear');
  await kairos.button('追加').click();

  await expect(kairos.mission).toContainText('達成！');
  await expect(kairos.mission).toContainText('DDS の自動発見');
  await expect(kairos.missions).toContainText(/達成 1 \/ \d+/);

  await kairos.page.reload();
  await kairos.waitUntilReady();
  await kairos.button('Sandbox / 自由実験モード').click();
  await expect(kairos.missions).toContainText(/達成 1 \/ \d+/);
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

test('wiring a servo to the distance sensor completes the servo mission', async ({ kairos }) => {
  await kairos.openMissions();
  await kairos.selectMission('距離に合わせて腕を動かす');
  await kairos.addDevice('servo', 'arm');
  await expect(kairos.mission).toContainText('挑戦中');

  await kairos.remap(kairos.servo('arm'), 'サーボ arm の結線を変更', 'サーボ arm の入力トピック', '/sensors/front/distance');
  await expect(kairos.mission).toContainText('達成！');
  await expect(kairos.mission).toContainText('1 対多');
});

test('wiring a buzzer to a pressed switch completes the doorbell mission', async ({ kairos }) => {
  await kairos.openMissions();
  await kairos.selectMission('呼び鈴を鳴らす');
  await kairos.addDevice('switch', 'door');
  await kairos.addDevice('buzzer', 'bell');

  await kairos.button('スイッチ door を押す').click();
  await expect(kairos.switch('door').getByTestId('switch-state')).toHaveText('受信値: true');
  await expect(kairos.mission).toContainText('挑戦中');

  await kairos.remap(kairos.buzzer('bell'), 'ブザー bell の結線を変更', 'ブザー bell の入力トピック', '/switches/door/pressed');
  await expect(kairos.buzzer('bell').getByTestId('buzzer-state')).toHaveText('鳴っている（ピー）');
  await expect(kairos.mission).toContainText('達成！');
});

test('a distance sensor, a converter set to "at or below" and a buzzer complete the parking alarm mission', async ({
  kairos,
}) => {
  await kairos.openMissions();
  await kairos.selectMission('近づいたら警告を鳴らす');
  await kairos.addDevice('converter', 'near');
  await kairos.addDevice('buzzer', 'beep');
  const converter = kairos.converter('near');
  const state = kairos.buzzer('beep').getByTestId('buzzer-state');

  // Left at "at or above 30", the buzzer sounds while the obstacle is far: that is not the goal.
  await kairos.remap(converter, '変換ノード near の入力トピックを変更', '変換ノード near の入力トピック', '/sensors/front/distance');
  await kairos.remap(converter, '変換ノード near の出力トピックを変更', '変換ノード near の出力トピック', '/buzzers/beep/on');
  await expect(state).toHaveText('鳴っている（ピー）');
  await expect(kairos.mission).toContainText('挑戦中');

  await converter.getByLabel('変換ノード near の条件', { exact: true }).selectOption('below');
  await converter.getByLabel('変換ノード near のしきい値', { exact: true }).fill('20');
  await converter.getByRole('button', { name: 'しきい値を設定', exact: true }).click();
  await expect(state).toHaveText('静か');
  await expect(kairos.mission).toContainText('挑戦中');

  await kairos.setRange('距離センサー front の距離', 15);
  await expect(state).toHaveText('鳴っている（ピー）');
  await expect(kairos.mission).toContainText('達成！');
});

test('the mission bar takes one row: the mission picker, previous and next, the progress and the reset button', async ({ kairos }) => {
  await kairos.openMissions();
  const picker = (await kairos.missions.getByRole('combobox', { name: 'ミッションを選ぶ' }).boundingBox())!;
  const middle = (box: { y: number; height: number }) => box.y + box.height / 2;

  for (const item of [
    kairos.button('前のミッションを選ぶ'),
    kairos.button('次のミッションを選ぶ'),
    kairos.missions.getByText(/^達成 \d+ \/ \d+$/),
    kairos.button('記録を消す'),
  ]) {
    const box = (await item.boundingBox())!;
    expect(Math.abs(middle(box) - middle(picker))).toBeLessThan(picker.height / 2);
  }
  // The selected mission comes right under that row, not under rows of mission buttons.
  const detail = (await kairos.mission.boundingBox())!;
  expect(detail.y - (picker.y + picker.height)).toBeLessThan(picker.height);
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

test('a node written in the node editor that reads a sensor and drives the motor completes that mission', async ({
  kairos,
}) => {
  await kairos.openMissions();
  await kairos.selectMission('自分のノードでモーターを動かす');

  const panel = await kairos.openTab('ノード作成');
  const output = panel.getByRole('log', { name: 'ノードの出力' });
  await panel.getByRole('combobox', { name: 'ひな形' }).selectOption('converter');
  await panel.getByRole('button', { name: 'ひな形から追加', exact: true }).click();
  await panel.getByRole('textbox', { name: 'コード' }).click();
  await kairos.page.keyboard.press('ControlOrMeta+a');
  await kairos.page.keyboard.insertText(DRIVER);

  // The controller sends to the same topic: commands from two nodes cannot be told apart.
  await panel.getByRole('button', { name: '実行', exact: true }).click();
  await expect(output).toContainText('速さ 0.3', { timeout: 15_000 });
  await expect(kairos.mission).toContainText('挑戦中');

  await kairos.button('安全制御を停止').click();
  await expect(kairos.mission).toContainText('達成！');
  await expect(kairos.mission).toContainText('「受けて、加工して、送る」ノード');

  // The node now does the controller's job: an obstacle stops the motor.
  await kairos.setRange('距離センサー front の距離', 10);
  await expect(output).toContainText('速さ 0.0');
  await expect(kairos.motorMotion('main')).toHaveText('停止');

  await panel.getByRole('button', { name: '停止', exact: true }).click();
  await expect(output).toContainText('[停止しました]');
  await expect(output).not.toContainText('Traceback');
});

const DRIVER = `import rclpy
from rclpy.executors import ExternalShutdownException
from rclpy.node import Node
from geometry_msgs.msg import Twist
from std_msgs.msg import Float32


class MyDriver(Node):
    def __init__(self):
        super().__init__('my_converter')
        self.publisher = self.create_publisher(Twist, '/motors/main/cmd_vel', 10)
        self.create_subscription(Float32, '/sensors/front/distance', self.on_distance, 10)
        self.speed = None

    def on_distance(self, message):
        command = Twist()
        command.linear.x = 0.0 if message.data <= 20.0 else 0.3
        self.publisher.publish(command)
        if command.linear.x != self.speed:
            self.speed = command.linear.x
            print(f'速さ {self.speed:.1f}')


def main():
    rclpy.init()
    node = MyDriver()
    try:
        rclpy.spin(node)
    except (KeyboardInterrupt, ExternalShutdownException):
        pass


main()
`;

test('raising the controller\'s threshold from the console stops the motor farther away and completes that mission', async ({
  kairos,
}) => {
  await kairos.openMissions();
  await kairos.selectMission('止まる距離を変える');

  // With the default threshold (20 cm), an obstacle at 30 cm does not stop the motor.
  await kairos.setRange('距離センサー front の距離', 30);
  await expect(kairos.motorMotion('main')).toHaveText('前進');
  await expect(kairos.mission).toContainText('挑戦中');

  const panel = await kairos.openTab('コンソール');
  await panel.getByRole('combobox', { name: 'コマンド' }).fill('ros2 param set /safety_controller threshold 40.0');
  await panel.getByRole('button', { name: '実行', exact: true }).click();
  await expect(panel.getByRole('log', { name: '出力' })).toContainText('Set parameter successful');

  await expect(kairos.motorMotion('main')).toHaveText('停止');
  await expect(kairos.mission).toContainText('達成！');
  await expect(kairos.mission).toContainText('ノードを再起動することもなく');
});

/** Adds the servo arm and opens the action tab on its move action. */
async function openServoAction(kairos: Parameters<Parameters<typeof test>[2]>[0]['kairos']) {
  await kairos.addDevice('servo', 'arm');
  const panel = await kairos.openTab('アクション');
  const action = panel.getByRole('combobox', { name: 'アクション' });
  await expect(action.locator('option', { hasText: '/servos/arm/move' })).toBeAttached();
  await action.selectOption('/servos/arm/move');
  return panel;
}

test('adding a sensor with a service call, then being refused the same name, completes the two service missions', async ({
  kairos,
}) => {
  await kairos.openMissions();
  await kairos.selectMission('サービスでセンサーを足す');
  // The button calls the same service, but the mission is about making the call.
  await kairos.addDevice('sensor', 'left');
  await expect(kairos.sensor('left')).toBeVisible();
  await kairos.page.waitForTimeout(1000);
  await expect(kairos.mission).toContainText('挑戦中');

  const panel = await kairos.openTab('サービス呼び出し');
  const response = panel.getByLabel('レスポンス');
  await panel.getByRole('combobox', { name: 'サービス' }).selectOption('/device_manager/add_device');
  await panel.getByRole('button', { name: '呼び出す' }).click();
  await expect(response).toContainText('"success": true');
  await expect(kairos.mission).toContainText('達成！');

  await kairos.selectMission('断られた返事を読む');
  await expect(kairos.mission).toContainText('挑戦中');
  await panel.getByRole('button', { name: '呼び出す' }).click();
  await expect(response).toContainText('already exists');
  await expect(kairos.mission).toContainText('達成！');
});

test('a goal that succeeds in the action tab completes that mission, but not one that ended before', async ({ kairos }) => {
  const panel = await openServoAction(kairos);
  const status = panel.getByTestId('action-status');
  const send = async (goal: string) => {
    await panel.getByRole('textbox', { name: 'ゴール (JSON)' }).fill(goal);
    await panel.getByRole('button', { name: 'ゴールを送る' }).click();
    await expect(status).toHaveText('成功 (SUCCEEDED)');
  };

  // Sent in sandbox mode: the missions first see it already ended.
  await send('{ "angle": 100, "speed": 60 }');
  await kairos.openMissions();
  await kairos.selectMission('アクションでサーボを動かす');
  await kairos.page.waitForTimeout(1000);
  await expect(kairos.mission).toContainText('挑戦中');

  await send('{ "angle": 150, "speed": 60 }');
  await expect(kairos.mission).toContainText('達成！');
  await expect(kairos.mission).toContainText('途中経過（フィードバック）');
});

test('cancelling a slow goal in the action tab completes that mission', async ({ kairos }) => {
  const panel = await openServoAction(kairos);
  await kairos.openMissions();
  await kairos.selectMission('アクションを途中で取り消す');

  await panel.getByRole('textbox', { name: 'ゴール (JSON)' }).fill('{ "angle": 180, "speed": 10 }');
  await panel.getByRole('button', { name: 'ゴールを送る' }).click();
  await expect(panel.getByLabel('フィードバック', { exact: true })).toContainText('"remaining"');
  await panel.getByRole('button', { name: 'キャンセル' }).click();

  await expect(panel.getByTestId('action-status')).toHaveText('キャンセル (CANCELED)');
  await expect(kairos.mission).toContainText('達成！');
});

test('a fixed frame added under the servo\'s tip from the console completes that mission and shows in the tf tab', async ({
  kairos,
}) => {
  await kairos.addDevice('servo', 'arm');
  await kairos.openMissions();
  await kairos.selectMission('座標系を足す');

  const consolePanel = await kairos.openTab('コンソール');
  await consolePanel
    .getByRole('combobox', { name: 'コマンド' })
    .fill('ros2 run tf2_ros static_transform_publisher --x 0.05 --frame-id arm_tip --child-frame-id gripper');
  await consolePanel.getByRole('button', { name: '実行', exact: true }).click();

  await expect(kairos.mission).toContainText('達成！', { timeout: 15_000 });
  await expect(kairos.mission).toContainText('/tf_static に一度だけ');

  // The tf tab shows it under the tip; with the arm at 90 degrees, it is 15 cm up from the base.
  const tf = await kairos.openTab('座標系 (tf)');
  await expect(tf.getByRole('list', { name: '座標系の木' }).getByRole('listitem')).toHaveText([
    'base',
    'arm_arm',
    'arm_tip',
    'gripper（固定）',
  ]);
  await tf.getByRole('combobox', { name: '見る座標系' }).selectOption('gripper');
  await expect(tf.getByTestId('tf-y')).toHaveText('y: 0.150 m');

  // The publisher keeps running until it is stopped: stop it, so that later tests see no gripper.
  const again = await kairos.openTab('コンソール');
  await again.getByRole('button', { name: '停止', exact: true }).click();
  await expect(again.getByRole('log', { name: '出力' })).toContainText('[停止しました]');
});

test('raising both thresholds of the self-driving car sample completes the early brake mission', async ({
  kairos,
}) => {
  await kairos.openMissions();
  await kairos.selectMission('自動運転車のブレーキを早める');
  // The mission opens its own sample, once told the devices running are replaced.
  await kairos.button('サンプル「自動運転車」を開く').click();
  await expect(kairos.page.getByText(/サンプルのデバイスと入れ替わります/)).toBeVisible();
  await kairos.button('入れ替えて開く').click();
  await expect(kairos.page.getByRole('status')).toContainText('サンプル「自動運転車」を読み込みました', { timeout: 30_000 });
  const twist = kairos.diffDrive('base').getByTestId('diff-twist-base');
  const lamp = kairos.led('brake').getByTestId('led-state');

  // Only the controller stops farther away: the car stops, but its brake lamp stays off.
  await kairos.setRange('しきい値', 30);
  await kairos.setRange('距離センサー front の距離', 25);
  await expect(twist).toHaveText('前進 0.00 m/s・曲がる 0.00 rad/s');
  await expect(lamp).toHaveText('消灯');
  await expect(kairos.mission).toContainText('挑戦中');

  const converter = kairos.converter('brake');
  await converter.getByLabel('変換ノード brake のしきい値', { exact: true }).fill('30');
  await converter.getByRole('button', { name: 'しきい値を設定', exact: true }).click();
  await expect(lamp).toHaveText('点灯');
  await expect(kairos.mission).toContainText('達成！');
});

test('a node that turns the floor color into a distance for the controller completes the red mark mission', async ({
  kairos,
  electronApp,
}) => {
  await kairos.openMissions();
  await kairos.selectMission('赤い印で止まる');
  await chooseMenuItem(electronApp, 'sample-amr');
  await expect(kairos.page.getByRole('status')).toContainText('搬送ロボット', { timeout: 30_000 });
  const twist = kairos.diffDrive('base').getByTestId('diff-twist-base');
  await expect(twist).toHaveText('前進 0.50 m/s・曲がる 0.00 rad/s');

  const panel = await kairos.openTab('ノード作成');
  const output = panel.getByRole('log', { name: 'ノードの出力' });
  await panel.getByRole('combobox', { name: 'ひな形' }).selectOption('converter');
  await panel.getByRole('button', { name: 'ひな形から追加', exact: true }).click();
  await panel.getByRole('textbox', { name: 'コード' }).click();
  await kairos.page.keyboard.press('ControlOrMeta+a');
  await kairos.page.keyboard.insertText(FLOOR_MARK);
  await panel.getByRole('button', { name: '実行', exact: true }).click();
  await expect(output).toContainText('色 blue', { timeout: 15_000 });

  const controller = kairos.controller;
  await controller.getByRole('button', { name: '安全制御の結線を変更', exact: true }).click();
  await controller.getByLabel('追加の入力トピック', { exact: true }).fill('/floor_mark/distance');
  await controller.getByRole('button', { name: '結線を適用', exact: true }).click();
  await expect(kairos.mission).toContainText('挑戦中');

  await kairos.label('カラーセンサー floor の前にある物の色').selectOption('red');
  await expect(output).toContainText('色 red');
  await expect(twist).toHaveText('前進 0.00 m/s・曲がる 0.00 rad/s');
  await expect(kairos.mission).toContainText('達成！');

  await panel.getByRole('button', { name: '停止', exact: true }).click();
  await expect(output).toContainText('[停止しました]');
  await expect(output).not.toContainText('Traceback');
});

const FLOOR_MARK = `import rclpy
from rclpy.executors import ExternalShutdownException
from rclpy.node import Node
from std_msgs.msg import Float32, String


class FloorMark(Node):
    def __init__(self):
        super().__init__('floor_mark')
        self.publisher = self.create_publisher(Float32, '/floor_mark/distance', 10)
        self.create_subscription(String, '/color_sensors/floor/name', self.on_color, 10)
        self.color = None

    def on_color(self, message):
        self.publisher.publish(Float32(data=0.0 if message.data == 'red' else 100.0))
        if message.data != self.color:
            self.color = message.data
            print(f'色 {self.color}')


def main():
    rclpy.init()
    node = FloorMark()
    try:
        rclpy.spin(node)
    except (KeyboardInterrupt, ExternalShutdownException):
        pass


main()
`;

test('wiring the four rotors of the drone sample to one topic and sending to it completes the throttle mission', async ({
  kairos,
  electronApp,
}) => {
  await kairos.openMissions();
  await kairos.selectMission('4 つのプロペラを 1 つの指令で回す');
  await chooseMenuItem(electronApp, 'sample-drone');
  await expect(kairos.page.getByRole('status')).toContainText('ドローン', { timeout: 30_000 });

  for (const rotor of ['front_l', 'front_r', 'rear_l', 'rear_r']) {
    const device = `BLDC モーター ${rotor}`;
    await kairos.remap(kairos.bldcMotor(rotor), `${device} の結線を変更`, `${device} の入力トピック`, '/drone/throttle');
  }

  await kairos.openInjector();
  await kairos.label('トピック名').fill('/drone/throttle');
  const types = kairos.label('メッセージ型');
  await expect(types.locator('option[value="std_msgs/msg/Float64"]')).toHaveCount(1, { timeout: 10_000 });
  await types.selectOption('std_msgs/msg/Float64');
  await kairos.label('メッセージ (JSON)').fill('{"data": 50}');
  await kairos.button('単発送信').click();

  await expect(kairos.mission).toContainText('達成！', { timeout: 15_000 });
});

test('an ultrasonic sensor moved to a topic of its own and wired back into the controller completes the sonar mission', async ({
  kairos,
}) => {
  await kairos.openMissions();
  await kairos.selectMission('超音波距離センサーで止める');
  await kairos.addDevice('ultrasonic', 'sonar');
  const sonar = kairos.ultrasonic('sonar');
  await expect(sonar.getByTestId('ultrasonic-range-sonar')).toHaveText('1.000 m');

  await kairos.remap(sonar, '超音波距離センサー sonar の結線を変更', '超音波距離センサー sonar の出力トピック', '/my_sonar');
  const controller = kairos.controller;
  await controller.getByRole('button', { name: '安全制御の結線を変更', exact: true }).click();
  await controller.getByLabel('追加の入力トピック', { exact: true }).fill('/my_sonar');
  await controller.getByRole('button', { name: '結線を適用', exact: true }).click();
  await expect(kairos.motorMotion('main')).toHaveText('前進');
  await expect(kairos.mission).toContainText('挑戦中');

  // 15 cm on the slider comes as 0.15 m; the controller reads the Range in metres.
  await kairos.setRange('超音波距離センサー sonar の距離', 15);
  await expect(sonar.getByTestId('ultrasonic-range-sonar')).toHaveText('0.150 m');
  await expect(kairos.motorMotion('main')).toHaveText('停止');
  await expect(kairos.mission).toContainText('達成！');
});

test('a distance sent from the topic injector that goes quiet has the controller stop the motor, completing that mission', async ({
  kairos,
}) => {
  await kairos.openMissions();
  await kairos.selectMission('途切れたセンサーを使わない');
  await kairos.button('距離センサー front を削除').click();
  await expect(kairos.graph).not.toContainText('/sensors/front');

  await kairos.openInjector();
  await kairos.label('トピック名').fill('/my_distance');
  await kairos.label('メッセージ型').selectOption('std_msgs/msg/Float32');
  await kairos.label('data').fill('80');
  await kairos.label('送信レート').selectOption('10');
  await kairos.button('連続送信').click();
  const controller = kairos.controller;
  await controller.getByRole('button', { name: '安全制御の結線を変更', exact: true }).click();
  await controller.getByLabel('追加の入力トピック', { exact: true }).fill('/my_distance');
  await controller.getByRole('button', { name: '結線を適用', exact: true }).click();
  await expect(kairos.motorMotion('main')).toHaveText('前進');
  await expect(kairos.mission).toContainText('挑戦中');

  // The sender goes quiet: after sensor_timeout (1 s) the controller no longer uses the reading.
  await kairos.button('停止').click();
  await expect(controller.getByRole('listitem', { name: '/my_distance' })).toContainText('古い（使っていない）');
  await expect(controller.getByRole('listitem', { name: '/my_distance' })).toContainText('秒前');
  await expect(kairos.motorMotion('main')).toHaveText('停止');
  await expect(kairos.mission).toContainText('達成！');
});

test('a motor given 2 s goes on after the controller stops, then stops by itself, completing that mission', async ({
  kairos,
}) => {
  await kairos.openMissions();
  await kairos.selectMission('モーターが自分で止まる');
  await kairos.setRange('DC モーター main の指令が途切れて止まるまでの時間', 2);
  await expect(kairos.page.getByRole('region', { name: 'DC モーター main' })).toContainText('2.0 秒');
  await expect(kairos.mission).toContainText('挑戦中');

  await kairos.button('安全制御を停止').click();
  const actual = kairos.page.getByRole('region', { name: 'DC モーター main' }).getByTestId('motor-actual-speed');
  await expect(actual).toHaveText('実際の速度: 0.00', { timeout: 5_000 });
  await expect(kairos.motorMotion('main')).toHaveText('信号なし');
  await expect(kairos.mission).toContainText('達成！');
});

test('the driving test sample solves the missions of the driving world, each by what it asks for', async ({ kairos }) => {
  test.setTimeout(300_000);
  await kairos.openMissions();
  await kairos.selectMission('ぶつからない停止距離を見つける');
  await kairos.button('サンプル「走行テスト」を開く').click();
  await kairos.button('入れ替えて開く').click();
  await expect(kairos.page.getByRole('status').first()).toContainText('サンプル「走行テスト」を読み込みました', { timeout: 30_000 });
  const panel = await kairos.openTab('走行環境');
  const trial = panel.getByRole('region', { name: '繰り返し試験' });
  const begin = trial.getByRole('button', { name: '試験を始める' });

  await kairos.setRange('しきい値', 60);
  await trial.getByLabel('回数').fill('10');
  await begin.click();
  await expect(trial.getByRole('status')).toContainText('10 回中 10 回合格', { timeout: 120_000 });
  await expect(kairos.mission).toContainText('達成！');

  await kairos.selectMission('合格の割合が変わる境目を見る');
  await expect(kairos.mission).toContainText('挑戦中');
  await trial.getByRole('combobox', { name: '変えるもの' }).selectOption({ label: '停止距離' });
  await trial.getByLabel('から（cm）').fill('20');
  await trial.getByLabel('まで（cm）').fill('60');
  await trial.getByLabel('きざみ（cm）').fill('40');
  await trial.getByLabel('回数').fill('3');
  await begin.click();
  await expect(kairos.mission).toContainText('達成！', { timeout: 90_000 });

  await kairos.selectMission('1 つでも途切れたら止める');
  await kairos.addDevice('ultrasonic', 'rear');
  await kairos.label('超音波距離センサー rear を載せる先').selectOption('rover');
  await kairos.setRange('超音波距離センサー rear の取り付ける向き', 180);
  await kairos.setRange('超音波距離センサー front の欠測', 100);
  await kairos.button('最初の位置に戻す').click();
  await expect(panel.getByRole('row', { name: /^rover/ })).toContainText('1 回', { timeout: 15_000 });
  await expect(kairos.mission).toContainText('挑戦中');
  await kairos.controller.getByRole('checkbox', { name: '1 つでも途切れたら止める' }).click();
  await expect(kairos.mission).toContainText('達成！');
});

test('a short sensor timeout completes the mission with the sensor that keeps going silent', async ({ kairos, electronApp }) => {
  test.setTimeout(300_000);
  await kairos.openMissions();
  await kairos.selectMission('途切れるセンサーでも止まる');
  await chooseMenuItem(electronApp, 'sample-drive');
  await expect(kairos.page.getByRole('status').first()).toContainText('サンプル「走行テスト」を読み込みました', { timeout: 30_000 });
  await kairos.setRange('しきい値', 60);
  await kairos.setRange('センサー値の有効時間', 0.3);
  await kairos.setRange('超音波距離センサー front の欠測', 30);
  await kairos.setRange('超音波距離センサー front の途切れる長さ', 1);
  const trial = (await kairos.openTab('走行環境')).getByRole('region', { name: '繰り返し試験' });
  await trial.getByLabel('回数').fill('10');
  await trial.getByLabel('制限時間（秒）').fill('60');
  await trial.getByRole('button', { name: '試験を始める' }).click();

  await expect(trial.getByRole('status')).toContainText('10 回中 10 回合格', { timeout: 240_000 });
  await expect(kairos.mission).toContainText('達成！');
});
