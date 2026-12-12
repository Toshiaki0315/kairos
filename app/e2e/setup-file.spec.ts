import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { ElectronApplication } from '@playwright/test';
import { chooseMenuItem, expect, test } from './fixtures';

// The devices running and their parameters (wiring included) go to a file and come back from it.

/** Answers the next save and open dialogs with `file`, as if the user had picked it. */
async function pickFile(electronApp: ElectronApplication, file: string): Promise<void> {
  await electronApp.evaluate(({ dialog }, picked) => {
    dialog.showSaveDialog = (async () => ({ canceled: false, filePath: picked })) as typeof dialog.showSaveDialog;
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [picked] })) as typeof dialog.showOpenDialog;
  }, file);
}

test('a saved setup comes back with its devices and their wiring', async ({ kairos, electronApp }) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'kairos-setup-'));
  const file = path.join(dir, 'lab.json');
  try {
    await pickFile(electronApp, file);
    await kairos.addDevice('switch', 'door');
    await kairos.addDevice('led', 'desk');
    await kairos.remap(kairos.led('desk'), 'LED desk の結線を変更', 'LED desk の入力トピック', '/switches/door/pressed');

    await chooseMenuItem(electronApp, 'setup-save');
    await expect(kairos.page.getByRole('status')).toHaveText('保存しました: lab.json（デバイス 5 台）');
    const saved = JSON.parse(await readFile(file, 'utf8'));
    expect(saved.devices).toContainEqual(
      expect.objectContaining({ kind: 'led', name: 'desk', parameters: expect.objectContaining({ topic: '/switches/door/pressed' }) }),
    );

    await kairos.button('LED desk を削除').click();
    await kairos.button('スイッチ door を削除').click();
    await expect(kairos.graph).not.toContainText('/switches/door');

    await chooseMenuItem(electronApp, 'setup-open');
    await expect(kairos.page.getByRole('status')).toHaveText('読み込みました: lab.json（デバイス 5 台）');
    await expect(kairos.page.getByRole('alert')).toHaveCount(0);
    const lamp = kairos.led('desk').getByTestId('led-state');
    await expect(lamp).toHaveText('消灯');
    await kairos.button('スイッチ door を押す').click();
    await expect(lamp).toHaveText('点灯');
    await expect(kairos.motorMotion('main')).toHaveText('前進');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('every kind of device loads back without a problem', async ({ kairos, electronApp }) => {
  const kinds = [
    'switch',
    'led',
    'thermometer',
    'light_sensor',
    'converter',
    'servo',
    'buzzer',
    'ultrasonic',
    'color_sensor',
    'imu',
    'lidar',
    'gps',
    'stepper',
    'bldc_motor',
    'linear_actuator',
    'diff_drive',
  ] as const;
  const dir = await mkdtemp(path.join(os.tmpdir(), 'kairos-setup-'));
  try {
    await pickFile(electronApp, path.join(dir, 'all.json'));
    for (const kind of kinds) await kairos.addDevice(kind, `a_${kind}`.slice(0, 16));
    // The emulator lists the devices of the graph, which it reads once a second: wait for the last one.
    await expect(kairos.graph).toContainText('/diff_drives/a_diff_drive');

    await chooseMenuItem(electronApp, 'setup-save');
    await expect(kairos.page.getByRole('status')).toHaveText(`保存しました: all.json（デバイス ${kinds.length + 3} 台）`);
    await chooseMenuItem(electronApp, 'setup-open');
    await expect(kairos.page.getByRole('status')).toHaveText(`読み込みました: all.json（デバイス ${kinds.length + 3} 台）`, {
      timeout: 30_000,
    });
    await expect(kairos.page.getByRole('alert')).toHaveCount(0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('every sample opens from the file menu without a problem', async ({ kairos, electronApp }) => {
  const samples = [
    ['arm', 'アームロボット', 6, '/linear_actuators/gripper'],
    ['car', '自動運転車', 8, '/diff_drives/base'],
    ['biped', '二足歩行ロボット', 9, '/servos/knee_r'],
    ['amr', '搬送ロボット', 8, '/linear_actuators/lift'],
    ['drone', 'ドローン', 11, '/bldc_motors/rear_r'],
    ['drive', '走行テスト', 5, '/diff_drives/rover'],
  ] as const;
  await kairos.waitUntilReady();
  for (const [id, title, count, node] of samples) {
    await chooseMenuItem(electronApp, `sample-${id}`);
    await expect(kairos.page.getByRole('status')).toHaveText(`サンプル「${title}」を読み込みました（デバイス ${count} 台）`, {
      timeout: 30_000,
    });
    // The problems are shown with the status, so they are there by now: name them if any.
    expect(await kairos.page.getByRole('alert').allTextContents()).toEqual([]);
    await expect(kairos.graph).toContainText(node);
  }
});

test('the self-driving car sample stops at an obstacle and lights its brake lamp', async ({ kairos, electronApp }) => {
  await kairos.waitUntilReady();
  await chooseMenuItem(electronApp, 'sample-car');
  await expect(kairos.page.getByRole('status')).toContainText('自動運転車', { timeout: 30_000 });
  const twist = kairos.diffDrive('base').getByTestId('diff-twist-base');
  const brake = kairos.led('brake').getByTestId('led-state');
  await expect(twist).toHaveText('前進 0.50 m/s・曲がる 0.00 rad/s');
  await expect(brake).toHaveText('消灯');

  await kairos.setRange('距離センサー front の距離', 10);

  await expect(twist).toHaveText('前進 0.00 m/s・曲がる 0.00 rad/s');
  await expect(brake).toHaveText('点灯');
});

test('the transport robot sample stops and sounds its alarm on the emergency stop', async ({ kairos, electronApp }) => {
  await kairos.waitUntilReady();
  await chooseMenuItem(electronApp, 'sample-amr');
  await expect(kairos.page.getByRole('status')).toContainText('搬送ロボット', { timeout: 30_000 });
  const twist = kairos.diffDrive('base').getByTestId('diff-twist-base');
  await expect(twist).toHaveText('前進 0.50 m/s・曲がる 0.00 rad/s');

  await kairos.button('スイッチ estop を押す').click();

  await expect(twist).toHaveText('前進 0.00 m/s・曲がる 0.00 rad/s');
  await expect(kairos.buzzer('alarm').getByTestId('buzzer-state')).toHaveText('鳴っている（ピー）');
});

test('the arm sample bends its elbow with the hand sensor', async ({ kairos, electronApp }) => {
  await kairos.waitUntilReady();
  await chooseMenuItem(electronApp, 'sample-arm');
  await expect(kairos.page.getByRole('status')).toContainText('アームロボット', { timeout: 30_000 });
  const command = kairos.servo('elbow').getByTestId('servo-command');
  await expect(command).toHaveText('指令: 60.0°');

  await kairos.setRange('距離センサー hand の距離', 90);

  await expect(command).toHaveText('指令: 90.0°');
});

test('the drone sample warns when its battery gets hot', async ({ kairos, electronApp }) => {
  await kairos.waitUntilReady();
  await chooseMenuItem(electronApp, 'sample-drone');
  await expect(kairos.page.getByRole('status')).toContainText('ドローン', { timeout: 30_000 });
  const lamp = kairos.led('warning').getByTestId('led-state');
  const alarm = kairos.buzzer('warning').getByTestId('buzzer-state');
  await expect(lamp).toHaveText('消灯');

  await kairos.setRange('温度センサー battery の温度', 50);

  await expect(lamp).toHaveText('点灯');
  await expect(alarm).toHaveText('鳴っている（ピー）');
});

test('a setup saved or opened is listed under the recent setups, opens from there without asking, and the list can be cleared', async ({
  kairos,
  electronApp,
}) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'kairos-setup-'));
  const file = path.join(dir, 'recent-lab.json');
  try {
    await pickFile(electronApp, file);
    await kairos.addDevice('led', 'desk');
    // Saving takes the devices from the graph, which shows the LED a moment after its card.
    await expect(kairos.graph).toContainText('/leds/desk');
    await chooseMenuItem(electronApp, 'setup-save');
    await expect(kairos.page.getByRole('status')).toHaveText('保存しました: recent-lab.json（デバイス 4 台）');
    const recentLabel = () =>
      electronApp.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('recent-0')?.label ?? null);
    await expect.poll(recentLabel).toBe('recent-lab.json');

    // Opening from the list does not ask: a dialog would fail the test.
    await electronApp.evaluate(({ dialog }) => {
      dialog.showOpenDialog = (async () => {
        throw new Error('asked for a file');
      }) as typeof dialog.showOpenDialog;
    });
    await kairos.button('LED desk を削除').click();
    await expect(kairos.graph).not.toContainText('/leds/desk');
    await chooseMenuItem(electronApp, 'recent-0');
    await expect(kairos.page.getByRole('status')).toHaveText('読み込みました: recent-lab.json（デバイス 4 台）');
    await expect(kairos.led('desk')).toBeVisible();

    await chooseMenuItem(electronApp, 'recent-clear');
    await expect.poll(recentLabel).toBeNull();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a setup file dropped on the window opens like one picked from the menu, and a file the page makes does not', async ({
  kairos,
  electronApp,
}) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'kairos-setup-'));
  const file = path.join(dir, 'dropped-lab.json');
  try {
    await pickFile(electronApp, file);
    await kairos.addDevice('led', 'desk');
    await expect(kairos.graph).toContainText('/leds/desk');
    await chooseMenuItem(electronApp, 'setup-save');
    await expect(kairos.page.getByRole('status')).toHaveText('保存しました: dropped-lab.json（デバイス 4 台）');
    await kairos.button('LED desk を削除').click();
    await expect(kairos.graph).not.toContainText('/leds/desk');
    await chooseMenuItem(electronApp, 'recent-clear');

    // A file made in the page has no path: nothing is read, and the window stays where it is.
    const url = kairos.page.url();
    await kairos.page.evaluate(() => {
      const data = new DataTransfer();
      data.items.add(new File(['{}'], 'made-in-page.json', { type: 'application/json' }));
      window.dispatchEvent(new DragEvent('drop', { dataTransfer: data, cancelable: true }));
    });
    await expect(kairos.page.getByRole('status')).toHaveText('保存しました: dropped-lab.json（デバイス 4 台）');
    expect(kairos.page.url()).toBe(url);

    // A real drop, as the OS gives it, with the file's path.
    const cdp = await kairos.page.context().newCDPSession(kairos.page);
    const data = { items: [], files: [file], dragOperationsMask: 1 };
    const dropHint = kairos.page.locator('.drop-hint');
    await cdp.send('Input.dispatchDragEvent', { type: 'dragEnter', x: 300, y: 300, data });
    await expect(dropHint).toHaveText('ここに落とすと組み合わせを開きます');
    for (const type of ['dragOver', 'drop'] as const) {
      await cdp.send('Input.dispatchDragEvent', { type, x: 300, y: 300, data });
    }
    await expect(dropHint).toHaveCount(0);
    await expect(kairos.page.getByRole('status')).toHaveText('読み込みました: dropped-lab.json（デバイス 4 台）');
    await expect(kairos.led('desk')).toBeVisible();
    expect(kairos.page.url()).toBe(url);
    const recentLabel = await electronApp.evaluate(
      ({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('recent-0')?.label ?? null,
    );
    expect(recentLabel).toBe('dropped-lab.json');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

