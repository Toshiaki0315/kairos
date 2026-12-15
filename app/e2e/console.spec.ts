import type { Locator } from '@playwright/test';
import { expect, test } from './fixtures';

// The console tab of the workbench: commands run inside the real ROS 2 container.

async function run(panel: Locator, commandLine: string): Promise<void> {
  await panel.getByRole('combobox', { name: 'コマンド' }).fill(commandLine);
  await panel.getByRole('button', { name: '実行', exact: true }).click();
}

test('a ros2 command runs in the container and shows its output', async ({ kairos }) => {
  const panel = await kairos.openTab('コンソール');
  const output = panel.getByRole('log', { name: '出力' });

  // The first ros2 command after the stack starts also starts the ros2 daemon, which has not
  // discovered the nodes yet and lists only a few topics. Run the command again until it has.
  await expect(async () => {
    await run(panel, 'ros2 topic list');
    await expect(output).toContainText('/sensors/front/distance', { timeout: 3000 });
  }).toPass({ timeout: 30_000 });

  await expect(output).toContainText('$ ros2 topic list');
  await expect(output).toContainText('/motors/main/cmd_vel');
  await expect(panel.getByRole('button', { name: '実行', exact: true })).toBeVisible();
});

test('a command that keeps running shows its output as it arrives, until it is stopped', async ({ kairos }) => {
  const panel = await kairos.openTab('コンソール');
  const output = panel.getByRole('log', { name: '出力' });

  // With the type given, echo does not have to find the topic first: right after the devices
  // were reset, the ros2 daemon may not have rediscovered it yet.
  await run(panel, 'ros2 topic echo /sensors/front/distance std_msgs/msg/Float32');
  await expect(output).toContainText('data: 50.0');

  await panel.getByRole('button', { name: '停止', exact: true }).click();
  await expect(output).toContainText('[停止しました]');

  // The command is gone from the container too, not only from the window. "[t]opic" keeps pgrep
  // from finding the shell that runs this very line, and the answer is looked for after the line
  // itself, which names it too. The console is free again before the next test uses it.
  await run(panel, 'pgrep -f "[t]opic echo" || echo no-echo-left');
  await expect(output).toHaveText(/echo no-echo-left\s+no-echo-left/);
  await expect(panel.getByRole('button', { name: '実行', exact: true })).toBeVisible();
});

test('a failed command shows its error and exit code, and pipes work', async ({ kairos }) => {
  const panel = await kairos.openTab('コンソール');
  const output = panel.getByRole('log', { name: '出力' });

  await run(panel, 'ros2 node list | grep -c safety; echo oops >&2; exit 3');

  await expect(output).toContainText('oops');
  await expect(output).toContainText('[終了コード 3]');
});
