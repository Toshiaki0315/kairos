import { expect, test } from './fixtures';

// The launch tab of the workbench: what `ros2 launch` in the real ROS 2 container runs and says.

test('shows the processes launch started and the launch file it runs', async ({ kairos }) => {
  const panel = await kairos.openTab('launch');
  const processes = panel.getByRole('table', { name: '起動したプロセス' });

  for (const name of ['rosbridge_websocket', 'rosapi_node', 'device_manager', 'graph_inspector']) {
    await expect(processes.getByRole('row', { name: new RegExp(`^${name}-\\d+ \\d+ 動作中`) })).toBeVisible();
  }
  await expect(panel.getByText('ros2 launch kairos_nodes kairos.launch.py')).toBeVisible();
  await expect(panel.getByRole('textbox', { name: 'launch ファイルの中身' })).toContainText(
    "executable='device_manager'",
  );
});

test('shows what a process logs as it happens, and filters it by process and level', async ({ kairos }) => {
  const panel = await kairos.openTab('launch');
  const output = panel.getByRole('log', { name: 'launch の出力' });
  // Wait for the processes, so the log is being followed before the device is added.
  await expect(panel.getByRole('table', { name: '起動したプロセス' })).toContainText('device_manager');

  await kairos.addDevice('thermometer', 'attic');
  await expect(output).toContainText('thermometer added: /thermometers/attic');

  const deviceManager = await panel
    .getByRole('combobox', { name: 'プロセス' })
    .locator('option', { hasText: /^device_manager-\d+$/ })
    .textContent();
  await panel.getByRole('combobox', { name: 'プロセス' }).selectOption(deviceManager!);
  await expect(output).toContainText('thermometer added: /thermometers/attic');
  await expect(output).not.toContainText('[rosbridge_websocket-');

  await panel.getByRole('combobox', { name: 'レベル' }).selectOption('ERROR');
  await expect(output).not.toContainText('thermometer added');
});
