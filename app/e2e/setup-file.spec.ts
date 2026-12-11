import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { ElectronApplication } from '@playwright/test';
import { expect, test } from './fixtures';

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

    await kairos.button('組み合わせを保存').click();
    await expect(kairos.page.getByRole('status')).toHaveText('保存しました: lab.json（デバイス 5 台）');
    const saved = JSON.parse(await readFile(file, 'utf8'));
    expect(saved.devices).toContainEqual(
      expect.objectContaining({ kind: 'led', name: 'desk', parameters: expect.objectContaining({ topic: '/switches/door/pressed' }) }),
    );

    await kairos.button('LED desk を削除').click();
    await kairos.button('スイッチ door を削除').click();
    await expect(kairos.graph).not.toContainText('/switches/door');

    await kairos.button('組み合わせを読み込む').click();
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

    await kairos.button('組み合わせを保存').click();
    await expect(kairos.page.getByRole('status')).toHaveText(`保存しました: all.json（デバイス ${kinds.length + 3} 台）`);
    await kairos.button('組み合わせを読み込む').click();
    await expect(kairos.page.getByRole('status')).toHaveText(`読み込みました: all.json（デバイス ${kinds.length + 3} 台）`, {
      timeout: 30_000,
    });
    await expect(kairos.page.getByRole('alert')).toHaveCount(0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
