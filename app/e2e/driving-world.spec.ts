import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { templateById } from '../src/workbench/nodeTemplates';
import { chooseMenuItem, expect, test } from './fixtures';

// The driving world: diff drives run in a room with pillars, and the sensors on them measure it.

test('the driving test hits the pillar with a stop distance of 20 cm, and stops short of it with 60 cm', async ({ kairos, electronApp }) => {
  await chooseMenuItem(electronApp, 'sample-drive');
  await expect(kairos.page.getByRole('status')).toHaveText('サンプル「走行テスト」を読み込みました（デバイス 5 台）', { timeout: 30_000 });
  expect(await kairos.page.getByRole('alert').allTextContents()).toEqual([]);
  const panel = await kairos.openTab('走行環境');
  const [gap, lowest, hits] = [0, 1, 2].map((i) => panel.getByRole('row', { name: /^rover/ }).getByRole('cell').nth(i));

  // 0.2 s of delay, and 0.5 m/s² to brake with from 0.5 m/s: it needs about 45 cm.
  await expect(gap).toHaveText('接触');
  await expect(lowest).toHaveText('0.0 cm');
  await expect(hits).toHaveText('1 回');

  await kairos.setRange('しきい値', 60);
  await kairos.button('最初の位置に戻す').click();
  await expect(hits).toHaveText('0 回');
  // What the sensors on it see is drawn with it.
  await expect(panel.getByTestId('world-scan-top')).toBeAttached();
  await expect(panel.getByTestId('world-cone-front')).toBeAttached();

  // It stops once its sensor is within 60 cm, and rolls on for up to 45 cm.
  const base = kairos.diffDrive('rover').getByTestId('diff-twist-rover');
  await expect.poll(async () => parseFloat((await lowest.textContent()) ?? '')).toBeLessThan(60);
  await expect(base).toHaveText(/前進 0\.00 m\/s/);
  await expect(lowest).toHaveText(/^(1[2-9]|2\d)\.\d cm$/);
  await expect(hits).toHaveText('0 回');
});

test('the room is started and ended in its tab, and moving a pillar changes what a sensor on a base sees', async ({ kairos }) => {
  await kairos.button('安全制御を停止').click();
  await kairos.addDevice('diff_drive', 'rover');
  await kairos.addDevice('ultrasonic', 'front');
  const card = kairos.ultrasonic('front');
  const range = card.getByTestId('ultrasonic-range-front');
  await expect(range).toHaveText('1.000 m');
  await kairos.label('超音波距離センサー front を載せる先').selectOption('rover');
  await expect(card).toContainText('走行環境がないので、何も映らない');
  await expect(range).toHaveText('範囲外');
  await expect(kairos.label('超音波距離センサー front の距離')).toBeDisabled();

  const panel = await kairos.openTab('走行環境');
  await kairos.button('走行環境を始める').click();
  // From the edge of the base (0.18 m) to the near side of the pillar (1.5 - 0.25 m).
  await expect(range).toHaveText('1.070 m');
  await expect(kairos.graph).toContainText('/world/rover/clearance');
  await expect(panel.getByRole('row', { name: /^rover/ }).getByRole('cell').first()).toHaveText('107.0 cm');

  // Dragged 0.5 m nearer.
  const pillar = panel.getByRole('button', { name: /^柱 1（/ });
  await pillar.scrollIntoViewIfNeeded();
  const box = (await pillar.boundingBox())!;
  const metre = box.width / 0.5;
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await kairos.page.mouse.move(x, y);
  await kairos.page.mouse.down();
  await kairos.page.mouse.move(x - 0.2 * metre, y);
  await kairos.page.mouse.move(x - 0.5 * metre, y);
  await kairos.page.mouse.up();
  await expect(pillar).toHaveAccessibleName('柱 1（x 1.00 m・y 0.00 m・半径 0.25 m）');
  await expect(range).toHaveText('0.570 m');

  // Looking to the left: the wall is 2 m from the middle.
  await kairos.setRange('超音波距離センサー front の取り付ける向き', 90);
  await expect(range).toHaveText('1.820 m');

  // Without any pillar, straight ahead is the wall at 3 m.
  await kairos.button('柱 1 を削除').click();
  await kairos.setRange('超音波距離センサー front の取り付ける向き', 0);
  await expect(range).toHaveText('2.820 m');

  await kairos.button('走行環境を終える').click();
  await expect(kairos.button('走行環境を始める')).toBeVisible();
  await expect(range).toHaveText('範囲外');
});

test('a setup with the room comes back with its pillars and the sensors on their base', async ({ kairos, electronApp }) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'kairos-setup-'));
  const file = path.join(dir, 'room.json');
  try {
    await electronApp.evaluate(({ dialog }, picked) => {
      dialog.showSaveDialog = (async () => ({ canceled: false, filePath: picked })) as typeof dialog.showSaveDialog;
      dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [picked] })) as typeof dialog.showOpenDialog;
    }, file);
    await kairos.button('安全制御を停止').click();
    await kairos.addDevice('diff_drive', 'rover');
    await kairos.addDevice('lidar', 'top');
    await kairos.label('LiDAR top を載せる先').selectOption('rover');
    const panel = await kairos.openTab('走行環境');
    await kairos.button('走行環境を始める').click();
    await kairos.button('柱を追加').click();
    await kairos.label('柱 1 の x').fill('0.9');
    await expect(kairos.lidar('top').getByTestId('lidar-front-top')).toHaveText('0.650 m');

    await chooseMenuItem(electronApp, 'setup-save');
    await expect(kairos.page.getByRole('status')).toHaveText('保存しました: room.json（デバイス 5 台）');
    const saved = JSON.parse(await readFile(file, 'utf8')) as { devices: { kind: string; parameters: { pillars?: string[] } }[] };
    const world = saved.devices.find(({ kind }) => kind === 'world');
    expect(world?.parameters.pillars).toHaveLength(2);

    await kairos.button('走行環境を終える').click();
    await expect(kairos.button('走行環境を始める')).toBeVisible();
    await kairos.label('LiDAR top を載せる先').selectOption('');

    await chooseMenuItem(electronApp, 'setup-open');
    await expect(kairos.page.getByRole('status')).toHaveText('読み込みました: room.json（デバイス 5 台）', { timeout: 30_000 });
    await expect(kairos.page.getByRole('alert')).toHaveCount(0);
    await expect(panel.getByRole('button', { name: /^柱 \d（/ })).toHaveCount(2);
    await expect(kairos.label('LiDAR top を載せる先')).toHaveValue('rover');
    await expect(kairos.lidar('top').getByTestId('lidar-front-top')).toHaveText('0.650 m');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a trial repeats the run: none of 3 passes with a stop distance of 20 cm, all do with 60 cm', async ({ kairos, electronApp }) => {
  test.setTimeout(120_000);
  const dir = await mkdtemp(path.join(os.tmpdir(), 'kairos-trial-'));
  const file = path.join(dir, 'lab.csv');
  try {
    await electronApp.evaluate(({ dialog }, picked) => {
      dialog.showSaveDialog = (async () => ({ canceled: false, filePath: picked })) as typeof dialog.showSaveDialog;
    }, file);
    await chooseMenuItem(electronApp, 'sample-drive');
    await expect(kairos.page.getByRole('status').first()).toHaveText('サンプル「走行テスト」を読み込みました（デバイス 5 台）', { timeout: 30_000 });
    const panel = await kairos.openTab('走行環境');
    const trial = panel.getByRole('region', { name: '繰り返し試験' });
    const result = trial.getByRole('status');

    await trial.getByLabel('回数').fill('3');
    await trial.getByRole('button', { name: '試験を始める' }).click();
    await expect(result).toContainText('1 / 3 回目');
    await expect(kairos.button('最初の位置に戻す')).toBeDisabled();
    // It goes on while another tab is shown.
    await kairos.openTab('インスペクタ');
    await kairos.openTab('走行環境');
    await expect(result).toContainText('3 回中 0 回合格', { timeout: 40_000 });
    await expect(result).toContainText('衝突 3 回');
    await expect(trial.getByText('制御 安全制御・停止距離 20 cm・有効時間 1 秒・加速の限界 0.5 m/s²・超音波 front 遅れ 0.2 秒・ノイズなし・LiDAR top 遅れなし・ノイズなし')).toBeVisible();

    await kairos.setRange('しきい値', 60);
    await trial.getByRole('button', { name: '試験を始める' }).click();
    await expect(result).toContainText('3 回中 3 回合格', { timeout: 40_000 });
    await expect(trial.getByText(/失敗は多くても 63% ほど/)).toBeVisible();
    await expect(trial.getByRole('table', { name: 'これまでの試験' }).getByRole('row')).toHaveCount(2);

    await trial.getByRole('button', { name: 'CSV で保存' }).click();
    await expect(trial.getByText('保存しました: lab.csv')).toBeVisible();
    const csv = await readFile(file, 'utf8');
    expect(csv).toContain('停止距離,60 cm');
    expect(csv.match(/^\d,合格,/gm)).toHaveLength(3);

    // Without the controller nothing drives the base, and the trial says so.
    await kairos.button('安全制御を停止').click();
    await trial.getByRole('button', { name: '試験を始める' }).click();
    await expect(result).toContainText('rover に指令を送るノードがありません');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('readings that get lost: a short sensor timeout stops the base in time, but not when they read as nothing there', async ({ kairos, electronApp }) => {
  test.setTimeout(120_000);
  await chooseMenuItem(electronApp, 'sample-drive');
  await expect(kairos.page.getByRole('status').first()).toHaveText('サンプル「走行テスト」を読み込みました（デバイス 5 台）', { timeout: 30_000 });
  const sensor = '超音波距離センサー front';
  await kairos.setRange('しきい値', 60);
  await kairos.setRange('センサー値の有効時間', 0.3);
  await expect(kairos.page.getByRole('slider', { name: `${sensor} の途切れる長さ` })).toHaveCount(0);
  await kairos.setRange(`${sensor} の欠測`, 30);
  await kairos.setRange(`${sensor} の途切れる長さ`, 1);

  const panel = await kairos.openTab('走行環境');
  const trial = panel.getByRole('region', { name: '繰り返し試験' });
  const result = trial.getByRole('status');
  await trial.getByLabel('回数').fill('3');
  await trial.getByRole('button', { name: '試験を始める' }).click();
  await expect(result).toContainText('3 回中 3 回合格', { timeout: 60_000 });
  await expect(trial.getByText(/有効時間 0\.3 秒.*超音波 front 遅れ 0\.2 秒・ノイズなし・欠測 30%（1 秒ずつ、届かない）/)).toBeVisible();

  // Every echo lost, and each read as a free way: the controller has no reason to stop.
  await kairos.page.getByRole('combobox', { name: `${sensor} の失われた値` }).selectOption('clear');
  await kairos.setRange(`${sensor} の欠測`, 100);
  await trial.getByRole('button', { name: '試験を始める' }).click();
  await expect(result).toContainText('3 回中 0 回合格', { timeout: 60_000 });
  await expect(result).toContainText('衝突 3 回');

  // Every reading lost: what the sensor saw last is drawn as old, and the base never sets off.
  await kairos.page.getByRole('combobox', { name: `${sensor} の失われた値` }).selectOption('none');
  await trial.getByRole('button', { name: '試験を始める' }).click();
  await expect(result).toContainText('rover が動き出しません', { timeout: 20_000 });
});

test('a front sensor gone silent: the rear one alone lets the base hit the pillar, unless one silent sensor is to stop it', async ({ kairos, electronApp }) => {
  test.setTimeout(120_000);
  await chooseMenuItem(electronApp, 'sample-drive');
  await expect(kairos.page.getByRole('status').first()).toHaveText('サンプル「走行テスト」を読み込みました（デバイス 5 台）', { timeout: 30_000 });
  await kairos.addDevice('ultrasonic', 'rear');
  const rear = kairos.ultrasonic('rear');
  await rear.getByRole('combobox', { name: '超音波距離センサー rear を載せる先' }).selectOption('rover');
  await kairos.setRange('超音波距離センサー rear の取り付ける向き', 180);
  await kairos.setRange('しきい値', 60);
  await kairos.setRange('超音波距離センサー front の欠測', 100);

  const panel = await kairos.openTab('走行環境');
  const trial = panel.getByRole('region', { name: '繰り返し試験' });
  const result = trial.getByRole('status');
  await trial.getByLabel('回数').fill('2');
  await trial.getByRole('button', { name: '試験を始める' }).click();
  await expect(result).toContainText('衝突 2 回', { timeout: 60_000 });

  const { controller } = kairos;
  await controller.getByRole('checkbox', { name: '1 つでも途切れたら止める' }).click();
  await expect(controller.getByRole('listitem', { name: '/ultrasonics/front/range' })).toContainText('（止める）');
  await expect(controller.getByRole('listitem', { name: '/ultrasonics/rear/range' })).not.toContainText('（止める）');
  await trial.getByRole('button', { name: '試験を始める' }).click();
  await expect(result).toContainText('rover が動き出しません', { timeout: 20_000 });

  // With the front sensor back, the base sets off and stops in time.
  await kairos.setRange('超音波距離センサー front の欠測', 0);
  await trial.getByRole('button', { name: '試験を始める' }).click();
  await expect(result).toContainText('2 回中 2 回合格', { timeout: 60_000 });
  await expect(trial.getByText(/有効時間 1 秒・1 つでも途切れたら 止める/).first()).toBeVisible();
});

test('the stop distance is varied by itself: no run passes with 20 cm, all do with 60 cm, and the old one is back after that', async ({ kairos, electronApp }) => {
  test.setTimeout(120_000);
  await chooseMenuItem(electronApp, 'sample-drive');
  await expect(kairos.page.getByRole('status').first()).toHaveText('サンプル「走行テスト」を読み込みました（デバイス 5 台）', { timeout: 30_000 });
  await kairos.setRange('しきい値', 35);
  const panel = await kairos.openTab('走行環境');
  const trial = panel.getByRole('region', { name: '繰り返し試験' });
  const result = trial.getByRole('status');

  await trial.getByRole('combobox', { name: '変えるもの' }).selectOption({ label: '停止距離' });
  await trial.getByLabel('から（cm）').fill('20');
  await trial.getByLabel('まで（cm）').fill('60');
  await trial.getByLabel('きざみ（cm）').fill('40');
  await trial.getByLabel('回数').fill('2');
  await trial.getByRole('button', { name: '試験を始める' }).click();
  await expect(result).toContainText('停止距離 60 cm（2 / 2 通り目）', { timeout: 60_000 });
  await expect(result).toContainText('すべて合格した値: 60 cm', { timeout: 60_000 });
  const rows = trial.getByRole('table', { name: '値ごとの結果' }).getByRole('row');
  await expect(rows.nth(1)).toContainText('0 / 2');
  await expect(rows.nth(1)).toContainText('衝突 2 回');
  await expect(rows.nth(2)).toContainText('2 / 2');

  // The controller, not only its card, has the old stop distance again.
  await kairos.page.reload();
  await expect(kairos.controller.getByLabel('しきい値')).toHaveValue('35');
});

/** Stops 60 cm short of things, and breaks down on the way to the pillar in the second run it sees. */
const BREAKING_NODE = `import rclpy
from geometry_msgs.msg import Twist
from rclpy.node import Node
from sensor_msgs.msg import Range


class MyStopper(Node):
    def __init__(self):
        super().__init__('my_stopper')
        self.publisher = self.create_publisher(Twist, '/diff_drives/rover/cmd_vel', 10)
        self.create_subscription(Range, '/ultrasonics/front/range', self.on_range, 10)
        self.last = 0.0
        self.runs = 0

    def on_range(self, message):
        self.runs += message.range - self.last > 0.3
        self.last = message.range
        if self.runs == 2 and message.range < 0.8:
            raise ValueError('boom')
        command = Twist()
        command.linear.x = 0.5 if message.range > 0.6 else 0.0
        self.publisher.publish(command)


rclpy.init()
rclpy.spin(MyStopper())
`;

test('a trial asks for one node that drives the base, and fails a run in which that node broke down', async ({ kairos, electronApp }) => {
  test.setTimeout(120_000);
  await chooseMenuItem(electronApp, 'sample-drive');
  await expect(kairos.page.getByRole('status').first()).toHaveText('サンプル「走行テスト」を読み込みました（デバイス 5 台）', { timeout: 30_000 });
  const panel = await kairos.openTab('走行環境');
  const hits = panel.getByRole('row', { name: /^rover/ }).getByRole('cell').nth(2);
  await expect(hits).toHaveText('1 回');

  const editor = await kairos.openTab('ノード作成');
  await editor.getByRole('textbox', { name: 'ノードの名前' }).fill('my_stopper');
  await editor.getByRole('textbox', { name: 'コード' }).fill(BREAKING_NODE);
  await editor.getByRole('button', { name: '実行', exact: true }).click();
  await expect(kairos.diffDrive('rover')).toContainText('/my_stopper・安全制御がこの入力トピックへ送っています', { timeout: 15_000 });

  await kairos.openTab('走行環境');
  const trial = panel.getByRole('region', { name: '繰り返し試験' });
  const result = trial.getByRole('status');
  await trial.getByLabel('回数').fill('3');
  await trial.getByRole('button', { name: '試験を始める' }).click();
  await expect(result).toContainText('rover への指令が混ざります（/my_stopper・安全制御）');

  await kairos.button('安全制御を停止').click();
  await expect(kairos.diffDrive('rover')).toContainText('/my_stopperがこの入力トピックへ送っています');
  await trial.getByRole('button', { name: '試験を始める' }).click();
  await expect(result).toContainText('2 回中 1 回合格', { timeout: 40_000 });
  await expect(result).toContainText('指令が途切れた 1 回');
  await expect(result).toContainText('rover に指令を送るノードがありません');
  await expect(trial.getByText(/制御 \/my_stopper・加速の限界 0\.5 m\/s²/)).toBeVisible();
  await kairos.openTab('ノード作成');
  await expect(editor.getByRole('log', { name: 'ノードの出力' })).toContainText('ValueError: boom');

  // A command drives it as well, although ROS hides its node from the graph.
  const shell = await kairos.openTab('コンソール');
  await shell.getByRole('combobox', { name: 'コマンド' }).fill('ros2 topic pub -r 10 /diff_drives/rover/cmd_vel geometry_msgs/msg/Twist "{linear: {x: 0.5}}"');
  await shell.getByRole('button', { name: '実行', exact: true }).click();
  await expect(kairos.diffDrive('rover')).toContainText('ros2 コマンドがこの入力トピックへ送っています', { timeout: 15_000 });
  await kairos.openTab('走行環境');
  await trial.getByLabel('回数').fill('1');
  await trial.getByRole('button', { name: '試験を始める' }).click();
  await expect(result).toContainText('1 回中 0 回合格', { timeout: 30_000 });
  await expect(result).toContainText('衝突 1 回');
  await kairos.openTab('コンソール');
  await shell.getByRole('button', { name: '停止', exact: true }).click();
});

test('a trial starts a node of one\'s own anew for each run, tells its versions apart, and says when it broke down', async ({ kairos, electronApp }) => {
  test.setTimeout(180_000);
  await chooseMenuItem(electronApp, 'sample-own-control');
  await expect(kairos.page.getByRole('status').first()).toHaveText('サンプル「自分の制御を試す」を読み込みました（デバイス 4 台）', { timeout: 30_000 });
  const editor = await kairos.openTab('ノード作成');
  await editor.getByRole('combobox', { name: 'ひな形' }).selectOption('stopper');
  await editor.getByRole('button', { name: 'ひな形から追加' }).click();
  const code = editor.getByRole('textbox', { name: 'コード' });
  const output = editor.getByRole('log', { name: 'ノードの出力' });

  const panel = await kairos.openTab('走行環境');
  const trial = panel.getByRole('region', { name: '繰り返し試験' });
  const result = trial.getByRole('status');
  await trial.getByLabel('動かすもの').selectOption('my_stopper');
  await trial.getByLabel('回数').fill('3');
  await trial.getByRole('button', { name: '試験を始める' }).click();
  // While a trial uses it, nobody else can change or stop it.
  await kairos.openTab('ノード作成');
  await expect(editor.getByText(/繰り返し試験で使っています/)).toBeVisible();
  await kairos.openTab('走行環境');
  await expect(result).toContainText('3 回中 3 回合格', { timeout: 60_000 });
  await expect(trial.getByText(/制御 my_stopper（コード [0-9a-f]{6}）・加速の限界 0\.5 m\/s²/)).toBeVisible();
  await expect(trial.getByRole('button', { name: '試験を始める' })).toBeEnabled();

  // Too near to brake in time.
  await kairos.openTab('ノード作成');
  await expect(output).toContainText('[停止しました]');
  await code.fill(templateById('stopper').code.replace('STOP_M = 0.6', 'STOP_M = 0.2'));
  await kairos.openTab('走行環境');
  await trial.getByRole('button', { name: '試験を始める' }).click();
  await expect(result).toContainText('3 回中 0 回合格', { timeout: 60_000 });
  await expect(result).toContainText('衝突 3 回');

  // Breaks down on the way: the run fails, and the next one starts it again.
  await kairos.openTab('ノード作成');
  await code.fill(templateById('stopper').code.replace('        stopped = message', "        if message.range < 0.8:\n            raise ValueError('boom')\n        stopped = message"));
  await kairos.openTab('走行環境');
  await trial.getByLabel('回数').fill('2');
  await trial.getByRole('button', { name: '試験を始める' }).click();
  await expect(result).toContainText('2 回中 0 回合格', { timeout: 60_000 });
  await expect(result).toContainText('指令が途切れた 2 回');
  await expect(trial.getByRole('table', { name: '回ごとの結果' })).toContainText('終了コード 1: ValueError: boom');

  // Cannot even start: no use in trying it again.
  await kairos.openTab('ノード作成');
  await code.fill('def broken(:\n');
  await kairos.openTab('走行環境');
  await trial.getByRole('button', { name: '試験を始める' }).click();
  await expect(result).toContainText('my_stopper が、車体が走り出す前に終わりました（終了コード 1: SyntaxError', { timeout: 30_000 });
});

test('a node that avoids what is in its way passes a trial that asks it to keep going', async ({ kairos, electronApp }) => {
  test.setTimeout(120_000);
  await chooseMenuItem(electronApp, 'sample-own-control');
  await expect(kairos.page.getByRole('status').first()).toHaveText('サンプル「自分の制御を試す」を読み込みました（デバイス 4 台）', { timeout: 30_000 });
  const editor = await kairos.openTab('ノード作成');
  await editor.getByRole('combobox', { name: 'ひな形' }).selectOption('avoider');
  await editor.getByRole('button', { name: 'ひな形から追加' }).click();
  // Running already: the trial stops it and starts it again itself.
  await editor.getByRole('button', { name: '実行', exact: true }).click();
  await expect(kairos.diffDrive('rover')).toContainText('/my_avoiderがこの入力トピックへ送っています', { timeout: 15_000 });

  const panel = await kairos.openTab('走行環境');
  const trial = panel.getByRole('region', { name: '繰り返し試験' });
  const result = trial.getByRole('status');
  await trial.getByLabel('動かすもの').selectOption('my_avoider');
  await trial.getByLabel('合格の条件').selectOption('go');
  await trial.getByLabel('制限時間').fill('15');
  await trial.getByLabel('回数').fill('2');
  await trial.getByRole('button', { name: '試験を始める' }).click();
  await expect(result).toContainText('2 回中 2 回合格', { timeout: 60_000 });
  await expect(result).toContainText(/走った距離 [3-7]\.\d〜[3-7]\.\d m/);

  // Ended in the middle, the node is stopped as well.
  await trial.getByLabel('回数').fill('3');
  await trial.getByRole('button', { name: '試験を始める' }).click();
  await expect(kairos.diffDrive('rover')).toContainText('/my_avoiderがこの入力トピックへ送っています', { timeout: 15_000 });
  await trial.getByRole('button', { name: '中止' }).click();
  await expect(result).toContainText('中止しました');
  await expect(kairos.diffDrive('rover')).not.toContainText('この入力トピックへ送っています', { timeout: 15_000 });
});
