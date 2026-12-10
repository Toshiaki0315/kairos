import { expect, test } from './fixtures';

// The timeline tab: which nodes were running, which started and which ended.

test('the timeline shows the running nodes, then a device starting and ending', async ({ kairos }) => {
  const panel = await kairos.openTab('タイムライン');
  const events = panel.getByRole('list', { name: 'できごと' }).getByRole('listitem');
  const lanes = panel.getByRole('list', { name: 'ノードごとの帯' });

  // What the launch file started is there from the first look, the infrastructure included.
  await expect(events.filter({ hasText: '/device_manager' })).toContainText(['稼働中']);
  await expect(events.filter({ hasText: '/rosbridge_websocket' })).toContainText(['基盤']);
  await expect(events.filter({ hasText: '/sensors/front' })).toContainText(['デバイス']);
  await expect(panel.getByText(/^稼働中 \d+ ノード$/)).toBeVisible();

  await kairos.addDevice('sensor', 'rear');
  await expect(events.last()).toContainText('起動');
  await expect(events.last()).toContainText('/sensors/rear');
  await expect(lanes.locator('[data-node="/sensors/rear"] .timeline-bar.running')).toBeVisible();

  await kairos.button('距離センサー rear を削除').click();
  await expect(events.last()).toContainText('終了');
  await expect(events.last()).toContainText('/sensors/rear');
  await expect(lanes.locator('[data-node="/sensors/rear"] .timeline-bar.running')).toHaveCount(0);

  // One device added and removed once is one start and one end, also a few looks at the graph later.
  await kairos.page.waitForTimeout(3000);
  await expect(events.filter({ hasText: '/sensors/rear' })).toHaveText([/起動/, /終了/]);

  await panel.getByRole('button', { name: 'クリア' }).click();
  await expect(events.filter({ hasText: '/sensors/rear' })).toHaveCount(0);
  await expect(events.first()).toContainText('稼働中');
});
