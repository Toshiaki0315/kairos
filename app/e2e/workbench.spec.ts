import type { Locator } from '@playwright/test';
import { expect, test, type KaiRos } from './fixtures';

// The service call and parameter tabs of the workbench, against the real ROS 2 stack.

async function callService(panel: Locator, service: string): Promise<void> {
  await panel.getByRole('combobox', { name: 'サービス' }).selectOption(service);
  await panel.getByRole('button', { name: '呼び出す' }).click();
}

async function openParameters(kairos: KaiRos, node: string): Promise<Locator> {
  const panel = await kairos.openTab('パラメータ');
  await panel.getByRole('combobox', { name: 'ノード' }).selectOption(node);
  await expect(panel.getByRole('table')).toBeVisible();
  return panel;
}

async function setParameter(panel: Locator, name: string, value: string): Promise<void> {
  await panel.getByRole('textbox', { name, exact: true }).fill(value);
  await panel.getByRole('button', { name: `${name} を設定`, exact: true }).click();
}

test('calling the device manager services lists, adds and removes a device', async ({ kairos }) => {
  const panel = await kairos.openTab('サービス呼び出し');
  const response = panel.getByLabel('レスポンス');

  await callService(panel, '/device_manager/list_devices');
  await expect(response).toContainText('"safety_controller"');
  await expect(response).toContainText('"front"');

  // add_device starts from the example request: a sensor named rear.
  await callService(panel, '/device_manager/add_device');
  await expect(response).toContainText('"success": true');
  await expect(kairos.sensor('rear')).toBeVisible();
  await expect(kairos.graph).toContainText('/sensors/rear/distance');

  await callService(panel, '/device_manager/remove_device');
  await expect(kairos.sensor('rear')).toHaveCount(0);
  await expect(panel.getByRole('list', { name: '呼び出しログ' }).getByRole('listitem')).toHaveCount(3);
});

test('the inspector charts a distance kept beside the motor command it changes', async ({ kairos }) => {
  const panel = await kairos.openTab('インスペクタ');
  const chart = (topic: string, field: string) => panel.getByRole('figure', { name: `${topic} の ${field} の推移` });
  const distance = chart('/sensors/front/distance', 'data');
  const command = chart('/motors/main/cmd_vel', 'linear.x');

  await kairos.graph.getByText('/sensors/front/distance', { exact: true }).click();
  await expect(distance.locator('.value-line')).not.toHaveCount(0);
  await distance.getByRole('button', { name: '残して比べる' }).click();

  await kairos.graph.getByText('/motors/main/cmd_vel', { exact: true }).click();
  await expect(distance).toBeVisible();
  await expect(command.getByTestId('chart-latest')).toHaveText('0.5');
  // Both fit the tab at once: comparing them should not need scrolling.
  const bottoms = await panel.evaluate((el) => ({
    tab: el.getBoundingClientRect().bottom,
    charts: el.querySelector('.value-charts')!.getBoundingClientRect().bottom,
  }));
  expect(bottoms.charts).toBeLessThanOrEqual(bottoms.tab);

  await kairos.setRange('距離センサー front の距離', 10);
  await expect(distance.getByTestId('chart-latest')).toHaveText('10');
  await expect(command.getByTestId('chart-latest')).toHaveText('0');

  await command.getByTestId('chart-plot').hover();
  await expect(distance.getByTestId('chart-tooltip')).toBeVisible();
  await expect(command.getByTestId('chart-tooltip')).toContainText('秒前');

  await distance.getByRole('button', { name: '外す' }).click();
  await expect(panel.getByRole('figure')).toHaveCount(1);
});

test('in a small window the inspector keeps the topic name on one line beside the chart', async ({ electronApp, kairos }) => {
  const resize = (size: number[]) =>
    electronApp.evaluate(({ BrowserWindow }, [width, height]) => {
      const window = BrowserWindow.getAllWindows()[0];
      const before = window.getContentSize();
      window.setContentSize(width, height);
      return before;
    }, size);
  const before = await resize([1000, 627]);
  try {
    const panel = await kairos.openTab('インスペクタ');
    await kairos.graph.getByText('/motors/main/cmd_vel', { exact: true }).click();
    await expect(panel.getByRole('figure')).toBeVisible();
    const lines = await panel.getByRole('heading', { name: '/motors/main/cmd_vel' }).evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return range.getClientRects().length;
    });
    expect(lines).toBe(1);
  } finally {
    await resize(before);
  }
});

test('a failed service call shows the reason', async ({ kairos }) => {
  const panel = await kairos.openTab('サービス呼び出し');
  await panel.getByRole('combobox', { name: 'サービス' }).selectOption('/device_manager/add_device');
  await panel.getByRole('textbox', { name: 'リクエスト (JSON)' }).fill('{ "kind": "sensor", "name": "front" }');
  await panel.getByRole('button', { name: '呼び出す' }).click();

  await expect(panel.getByLabel('レスポンス')).toContainText('"success": false');
  await expect(panel.getByLabel('レスポンス')).toContainText('already exists');
});

test('changing the threshold in the parameter tab stops the motor, and a bad value is rejected', async ({ kairos }) => {
  const panel = await openParameters(kairos, '/safety_controller');
  await expect(panel.getByRole('textbox', { name: 'threshold', exact: true })).toHaveValue('20');

  await setParameter(panel, 'threshold', '60');
  await expect(panel.getByRole('status')).toHaveText('threshold を 60 に設定しました');
  await expect(kairos.motorMotion('main')).toHaveText('停止');

  await setParameter(panel, 'sensor_timeout', '0');
  await expect(panel.getByRole('alert')).toContainText('sensor_timeout must be positive');

  await setParameter(panel, 'threshold', '20');
  await expect(kairos.motorMotion('main')).toHaveText('前進');
});

test('turning the controller off in the parameter tab lets the motor run past an obstacle', async ({ kairos }) => {
  await kairos.setRange('距離センサー front の距離', 10);
  await expect(kairos.motorMotion('main')).toHaveText('停止');

  const panel = await openParameters(kairos, '/safety_controller');
  const enabled = panel.getByRole('checkbox', { name: 'enabled', exact: true });
  await enabled.uncheck();
  await expect(kairos.motorMotion('main')).toHaveText('前進');

  await enabled.check();
  await expect(kairos.motorMotion('main')).toHaveText('停止');
});

test('rewiring through string and string[] parameters cuts and restores the connection', async ({ kairos }) => {
  const sensor = await openParameters(kairos, '/sensors/front');
  await setParameter(sensor, 'topic', '/my_custom_distance');
  await expect(kairos.motorMotion('main')).toHaveText('停止');
  await expect(kairos.graph).toContainText('/my_custom_distance');

  // extra_sensor_topics has no value until it is set. The tab still offers it as string[] and
  // still shows the values of the other parameters (rclpy answers a batch read with nothing).
  const controller = await openParameters(kairos, '/safety_controller');
  const extra = controller.getByRole('row', { name: /^extra_sensor_topics\b/ });
  await expect(extra).toContainText('string[]');
  await expect(controller.getByRole('textbox', { name: 'threshold', exact: true })).toHaveValue('20');
  await expect(controller.getByRole('checkbox', { name: 'enabled', exact: true })).toBeChecked();
  await setParameter(controller, 'extra_sensor_topics', '/my_custom_distance');
  await expect(kairos.motorMotion('main')).toHaveText('前進');
});

test('the pillars of the room can be set in the parameter tab, one on each line', async ({ kairos }) => {
  const room = await kairos.openTab('走行環境');
  await kairos.button('走行環境を始める').click();
  await expect(room.getByRole('button', { name: /^柱 \d（/ })).toHaveCount(1);

  const panel = await openParameters(kairos, '/world');
  const pillars = panel.getByRole('textbox', { name: 'pillars', exact: true });
  await expect(pillars).toHaveValue('1.5, 0.0, 0.25');
  // What is shown can be set again as it is.
  await kairos.button('pillars を設定').click();
  await expect(panel.getByRole('status')).toHaveText('pillars を "1.5, 0.0, 0.25" に設定しました');

  await setParameter(panel, 'pillars', '1.0, 0.0, 0.25\n-1.0, 0.5, 0.1');
  await expect(panel.getByRole('status')).toContainText('"-1.0, 0.5, 0.1"');
  await kairos.openTab('走行環境');
  await expect(room.getByRole('button', { name: '柱 2（x -1.00 m・y 0.50 m・半径 0.10 m）' })).toBeVisible();
});
