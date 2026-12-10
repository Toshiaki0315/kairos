import { expect, test } from './fixtures';

// The coordinate frame tab: a servo publishes its frames on /tf, and the tab works out
// where one frame is seen from another.

test('a servo adds its frames, and the tip moves as the arm turns', async ({ kairos }) => {
  let panel = await kairos.openTab('座標系 (tf)');
  await expect(panel.getByText(/座標系はまだ流れていません/)).toBeVisible();

  await kairos.addDevice('servo', 'arm');
  await expect(panel.getByRole('list', { name: '座標系の木' }).getByRole('listitem')).toHaveText(['base', 'arm_arm', 'arm_tip']);
  // The arm starts at 90 degrees: its tip is 10 cm up the y axis of the base.
  await expect(panel.getByTestId('tf-x')).toHaveText('x: 0.000 m');
  await expect(panel.getByTestId('tf-y')).toHaveText('y: 0.100 m');
  await expect(panel.getByTestId('tf-yaw')).toHaveText('向き: 90.0°');
  await expect(panel.getByRole('img', { name: '上から見た図' }).getByText('arm_tip')).toBeVisible();

  // Turn the arm to 0 degrees with the action: the tip swings round to the x axis.
  const action = await kairos.openTab('アクション');
  await expect(action.getByRole('combobox', { name: 'アクション' }).locator('option', { hasText: '/servos/arm/move' })).toBeAttached();
  await action.getByRole('combobox', { name: 'アクション' }).selectOption('/servos/arm/move');
  await action.getByRole('textbox', { name: 'ゴール (JSON)' }).fill('{ "angle": 0, "speed": 180 }');
  await action.getByRole('button', { name: 'ゴールを送る' }).click();
  await expect(action.getByTestId('action-status')).toHaveText('成功 (SUCCEEDED)');

  panel = await kairos.openTab('座標系 (tf)');
  await expect(panel.getByTestId('tf-x')).toHaveText('x: 0.100 m');
  await expect(panel.getByTestId('tf-y')).toHaveText('y: 0.000 m');
  await expect(panel.getByTestId('tf-yaw')).toHaveText('向き: 0.0°');

  // Seen from the tip, the base is 10 cm behind.
  await panel.getByRole('combobox', { name: '基準の座標系' }).selectOption('arm_tip');
  await panel.getByRole('combobox', { name: '見る座標系' }).selectOption('base');
  await expect(panel.getByTestId('tf-x')).toHaveText('x: -0.100 m');
});

test('the frames of a removed servo disappear', async ({ kairos }) => {
  await kairos.addDevice('servo', 'arm');
  const panel = await kairos.openTab('座標系 (tf)');
  await expect(panel.getByRole('list', { name: '座標系の木' })).toContainText('arm_tip');

  await kairos.button('サーボ arm を削除').click();

  await expect(panel.getByText(/座標系はまだ流れていません/)).toBeVisible();
});

test('two servos share /tf without a duplicate-publisher warning', async ({ kairos }) => {
  await kairos.addDevice('servo', 'arm');
  await kairos.addDevice('servo', 'left');
  const panel = await kairos.openTab('座標系 (tf)');

  await expect(panel.getByRole('list', { name: '座標系の木' }).getByRole('listitem')).toHaveText([
    'base',
    'arm_arm',
    'arm_tip',
    'left_arm',
    'left_tip',
  ]);
  await expect(kairos.graph).toContainText('/tf');
  await expect(kairos.page.getByText(/Publisher 重複/)).toHaveCount(0);
  await expect(kairos.graph).not.toContainText('Publisher ×');
});
