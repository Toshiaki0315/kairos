import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { templateById } from '../src/workbench/nodeTemplates';
import { expect, test } from './fixtures';

// The node editor tab: Python written in the app runs as a real node in the ROS 2 container.

test('the starter node runs, appears in the graph, and goes away when it is stopped', async ({ kairos }) => {
  const panel = await kairos.openTab('ノード作成');
  const output = panel.getByRole('log', { name: 'ノードの出力' });

  await panel.getByRole('button', { name: '実行', exact: true }).click();
  await expect(output).toContainText('[my_node を起動しました]');
  await expect(output).toContainText('送信: 2.0', { timeout: 15_000 });
  await expect(kairos.graph).toContainText('/my_node/value');

  await panel.getByRole('button', { name: '停止', exact: true }).click();
  await expect(output).toContainText('[停止しました]');
  // A clean stop: the node ends without a traceback.
  await expect(output).not.toContainText('Traceback');
  await expect(kairos.graph).not.toContainText('/my_node/value', { timeout: 15_000 });
});

test('the "receive" template reads what a device publishes', async ({ kairos }) => {
  const panel = await kairos.openTab('ノード作成');
  const output = panel.getByRole('log', { name: 'ノードの出力' });
  await panel.getByRole('combobox', { name: 'ひな形' }).selectOption('listener');
  await panel.getByRole('button', { name: 'ひな形から追加', exact: true }).click();
  await expect(panel.getByRole('textbox', { name: 'ノードの名前' })).toHaveValue('my_listener');
  await expect(panel.getByRole('textbox', { name: 'コード' })).toContainText('class MyListener(Node):');

  await panel.getByRole('button', { name: '実行', exact: true }).click();
  await expect(output).toContainText('距離: 50 cm', { timeout: 15_000 });

  await kairos.setRange('距離センサー front の距離', 30);
  await expect(output).toContainText('距離: 30 cm');

  await panel.getByRole('button', { name: '停止', exact: true }).click();
  await expect(output).toContainText('[停止しました]');
  await expect(output).not.toContainText('Traceback');
});

test('the "receive, work on it, send" template drives an LED wired to its topic', async ({ kairos }) => {
  await kairos.addDevice('led', 'desk');
  const panel = await kairos.openTab('ノード作成');
  const output = panel.getByRole('log', { name: 'ノードの出力' });
  await panel.getByRole('combobox', { name: 'ひな形' }).selectOption('converter');
  await panel.getByRole('button', { name: 'ひな形から追加', exact: true }).click();

  await panel.getByRole('button', { name: '実行', exact: true }).click();
  await expect(output).toContainText('距離 50 cm → 遠い', { timeout: 15_000 });
  await expect(kairos.graph).toContainText('/my_converter/near');

  await kairos.remap(kairos.led('desk'), 'LED desk の結線を変更', 'LED desk の入力トピック', '/my_converter/near');
  await expect(kairos.led('desk').getByTestId('led-state')).toHaveText('消灯');
  await kairos.setRange('距離センサー front の距離', 20);
  await expect(output).toContainText('距離 20 cm → 近い');
  await expect(kairos.led('desk').getByTestId('led-state')).toHaveText('点灯');

  await panel.getByRole('button', { name: '停止', exact: true }).click();
  await expect(output).toContainText('[停止しました]');
});

test('the ultrasonic template sends the distance in cm, out-of-range readings included, for the controller to read', async ({
  kairos,
}) => {
  await kairos.addDevice('ultrasonic', 'rear');
  const panel = await kairos.openTab('ノード作成');
  const output = panel.getByRole('log', { name: 'ノードの出力' });
  await panel.getByRole('combobox', { name: 'ひな形' }).selectOption('sonar');
  await panel.getByRole('button', { name: 'ひな形から追加', exact: true }).click();
  await expect(panel.getByRole('textbox', { name: 'ノードの名前' })).toHaveValue('my_sonar');

  await panel.getByRole('button', { name: '実行', exact: true }).click();
  await kairos.setRange('超音波距離センサー rear の距離', 15);
  await expect(output).toContainText('距離: 0.150 m → 15.0 cm', { timeout: 15_000 });
  await kairos.setRange('超音波距離センサー rear の距離', 450);
  await expect(output).toContainText('範囲外（遠すぎる）→ 400 cm として送る');

  const controller = kairos.controller;
  await controller.getByRole('button', { name: '安全制御の結線を変更', exact: true }).click();
  await controller.getByLabel('追加の入力トピック', { exact: true }).fill('/my_sonar/distance');
  await controller.getByRole('button', { name: '結線を適用', exact: true }).click();
  await expect(controller.getByRole('listitem', { name: '/my_sonar/distance' })).toContainText('400.0 cm');

  await panel.getByRole('button', { name: '停止', exact: true }).click();
  await expect(output).toContainText('[停止しました]');
  await expect(output).not.toContainText('Traceback');
});

test('two nodes run at the same time, and one can be stopped without the other', async ({ kairos }) => {
  const panel = await kairos.openTab('ノード作成');
  const output = panel.getByRole('log', { name: 'ノードの出力' });
  const list = panel.getByRole('list', { name: 'ノード一覧' });
  const run = panel.getByRole('button', { name: '実行', exact: true });

  await run.click();
  await expect(output).toContainText('送信: 1.0', { timeout: 15_000 });
  await panel.getByRole('combobox', { name: 'ひな形' }).selectOption('listener');
  await panel.getByRole('button', { name: 'ひな形から追加', exact: true }).click();
  await run.click();
  await expect(output).toContainText('距離: 50 cm', { timeout: 15_000 });
  await expect(output).not.toContainText('送信');
  await expect(kairos.graph).toContainText('/my_node/value');
  await expect(kairos.graph).toContainText('/my_listener');

  // Stopping the listener leaves the talker running.
  await panel.getByRole('button', { name: '停止', exact: true }).click();
  await expect(output).toContainText('[停止しました]');
  await list.getByRole('button', { name: /my_node/ }).click();
  await expect(output).toContainText('送信: 4.0', { timeout: 15_000 });
  await expect(output).not.toContainText('距離');

  await panel.getByRole('button', { name: '停止', exact: true }).click();
  await expect(output).toContainText('[停止しました]');
});

test('what was written is still there after the window is reloaded', async ({ kairos }) => {
  let panel = await kairos.openTab('ノード作成');
  await panel.getByRole('textbox', { name: 'ノードの名前' }).fill('mine');
  await panel.getByRole('textbox', { name: 'コード' }).fill('print("kept")');
  await panel.getByRole('combobox', { name: 'ひな形' }).selectOption('listener');
  await panel.getByRole('button', { name: 'ひな形から追加', exact: true }).click();

  await kairos.page.reload();
  await kairos.waitUntilReady();
  panel = await kairos.openTab('ノード作成');

  const list = panel.getByRole('list', { name: 'ノード一覧' });
  await expect(list.getByRole('button')).toHaveText(['mine', 'my_listener']);
  await expect(panel.getByRole('textbox', { name: 'コード' })).toContainText('print("kept")');
  await panel.getByRole('button', { name: '実行', exact: true }).click();
  await expect(panel.getByRole('log', { name: 'ノードの出力' })).toContainText('kept');
});

test('the editor indents the line after a colon, so typed Python runs', async ({ kairos }) => {
  const panel = await kairos.openTab('ノード作成');
  const output = panel.getByRole('log', { name: 'ノードの出力' });
  const editor = panel.getByRole('textbox', { name: 'コード' });
  await editor.fill('');
  await editor.click();

  // No spaces are typed before the second line: the editor puts them there.
  await kairos.page.keyboard.type('for i in range(2):');
  await kairos.page.keyboard.press('Enter');
  await kairos.page.keyboard.type('print("line", i)');
  await expect(editor).toContainText('    print("line", i)');

  await panel.getByRole('button', { name: '実行', exact: true }).click();
  await expect(output).toContainText('line 0');
  await expect(output).toContainText('line 1');
  await expect(output).toContainText('[my_node が終了しました]');
});

test('a node that fails shows its traceback and exit code', async ({ kairos }) => {
  const panel = await kairos.openTab('ノード作成');
  const output = panel.getByRole('log', { name: 'ノードの出力' });
  await panel.getByRole('textbox', { name: 'コード' }).fill('print("before")\nraise ValueError("boom")\n');

  await panel.getByRole('button', { name: '実行', exact: true }).click();

  await expect(output).toContainText('before');
  await expect(output).toContainText('ValueError: boom');
  await expect(output).toContainText('/tmp/kairos_nodes/my_node.py", line 2');
  await expect(output).toContainText('[終了コード 1]');
});

test('a node is saved as a Python file, comes back from it next to the others, and runs', async ({ kairos, electronApp }) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'kairos-node-'));
  const file = path.join(dir, 'my_node.py');
  /** Answers the dialogs with `picked`, and tells what was offered. */
  const pick = (picked: string) =>
    electronApp.evaluate(({ dialog }, to) => {
      const offered = globalThis as { offeredPath?: string };
      dialog.showSaveDialog = (async (...args: unknown[]) => {
        offered.offeredPath = (args.at(-1) as { defaultPath: string }).defaultPath;
        return { canceled: false, filePath: to };
      }) as typeof dialog.showSaveDialog;
      dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [to] })) as typeof dialog.showOpenDialog;
    }, picked);
  try {
    await pick(file);
    const panel = await kairos.openTab('ノード作成');
    const nodes = panel.getByRole('list', { name: 'ノード一覧' }).getByRole('button');
    await panel.getByRole('button', { name: 'ファイルに保存' }).click();
    await expect(panel.getByText('保存しました: my_node.py')).toBeVisible();
    expect(await readFile(file, 'utf8')).toBe(templateById('talker').code);
    expect(await electronApp.evaluate(() => (globalThis as { offeredPath?: string }).offeredPath)).toMatch(/[\\/]my_node\.py$/);

    // Changed elsewhere, with the line ends of Windows.
    await writeFile(file, templateById('talker').code.replace('送信: ', 'ファイルから: ').replaceAll('\n', '\r\n'));
    await panel.getByRole('button', { name: 'ファイルから追加' }).click();
    await expect(panel.getByText(/my_node\.py を my_node_2 として追加しました/)).toBeVisible();
    await expect(nodes).toHaveText(['my_node', 'my_node_2']);
    await expect(panel.getByRole('textbox', { name: 'コード' })).toContainText('ファイルから: ');
    const output = panel.getByRole('log', { name: 'ノードの出力' });
    await expect(output).toHaveText('');
    await panel.getByRole('button', { name: '実行', exact: true }).click();
    await expect(output).toContainText('ファイルから: 2.0', { timeout: 15_000 });
    await panel.getByRole('button', { name: '停止', exact: true }).click();
    await expect(output).toContainText('[停止しました]');

    // Shift_JIS, as old editors write it.
    await writeFile(file, Buffer.from([0x23, 0x20, 0x8e, 0x7e, 0x82, 0xdc, 0x82, 0xe9]));
    await panel.getByRole('button', { name: 'ファイルから追加' }).click();
    await expect(panel.getByRole('alert')).toHaveText('追加できません: UTF-8 のテキストではありません');
    await expect(nodes).toHaveText(['my_node', 'my_node_2']);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
