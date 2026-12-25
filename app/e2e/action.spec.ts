import { expect, test } from './fixtures';

// The action tab: a goal, feedback on the way, a result at the end, and cancelling in between.

const MOVE = '/servos/arm/move';

async function openMove(kairos: Parameters<Parameters<typeof test>[2]>[0]['kairos']) {
  await kairos.addDevice('servo', 'arm');
  const panel = await kairos.openTab('アクション');
  await expect(panel.getByRole('combobox', { name: 'アクション' }).locator('option', { hasText: MOVE })).toBeAttached();
  await panel.getByRole('combobox', { name: 'アクション' }).selectOption(MOVE);
  await expect(panel.getByText('kairos_interfaces/action/MoveServo')).toBeVisible();
  return panel;
}

test('a goal turns the servo, with feedback on the way and a result at the end', async ({ kairos }) => {
  const panel = await openMove(kairos);
  const status = panel.getByTestId('action-status');
  const angle = kairos.servo('arm').getByTestId('servo-angle');
  await expect(angle).toHaveText('実際の角度: 90°');

  await panel.getByRole('textbox', { name: 'ゴール (JSON)' }).fill('{ "angle": 120, "speed": 30 }');
  await panel.getByRole('button', { name: 'ゴールを送る' }).click();

  // 30 degrees at 30 degrees per second: the arm is on its way for a second.
  await expect(status).toHaveText('実行中');
  await expect(panel.getByLabel('フィードバック', { exact: true })).toContainText('"remaining"');
  await expect(angle).not.toHaveText('実際の角度: 90°');

  await expect(status).toHaveText('成功 (SUCCEEDED)');
  await expect(panel.getByLabel('結果', { exact: true })).toContainText('"angle": 120');
  await expect(angle).toHaveText('実際の角度: 120°');
  await expect(panel.getByRole('list', { name: 'アクションのログ' })).toContainText(`${MOVE} → 成功`);
  // The action's own hidden topics and services stay out of the graph.
  await expect(kairos.graph).not.toContainText('_action');
});

test('a goal can be cancelled, and the servo stops where it is', async ({ kairos }) => {
  const panel = await openMove(kairos);
  const status = panel.getByTestId('action-status');

  await panel.getByRole('textbox', { name: 'ゴール (JSON)' }).fill('{ "angle": 180, "speed": 10 }');
  await panel.getByRole('button', { name: 'ゴールを送る' }).click();
  await expect(panel.getByLabel('フィードバック', { exact: true })).toContainText('"remaining"');
  // Wait until the arm has visibly left its starting angle, then stop it.
  await expect(kairos.servo('arm').getByTestId('servo-angle')).not.toHaveText('実際の角度: 90°');
  await panel.getByRole('button', { name: 'キャンセル' }).click();

  await expect(status).toHaveText('キャンセル (CANCELED)');
  // The card follows the position topic (10 Hz), so the last value may still be on its way: the
  // arm has stopped once the card reads the same twice, half a second apart.
  const angle = kairos.servo('arm').getByTestId('servo-angle');
  let stoppedAt: string | null = null;
  await expect
    .poll(
      async () => {
        const before = stoppedAt;
        stoppedAt = await angle.textContent();
        return stoppedAt === before;
      },
      { intervals: [500] },
    )
    .toBe(true);
  expect(stoppedAt).not.toBe('実際の角度: 90°');
  expect(stoppedAt).not.toBe('実際の角度: 180°');
});

test('a goal ends when its servo is removed on the way, and another servo can be sent one', async ({ kairos }) => {
  const panel = await openMove(kairos);
  await kairos.addDevice('servo', 'hand');
  const status = panel.getByTestId('action-status');

  await panel.getByRole('textbox', { name: 'ゴール (JSON)' }).fill('{ "angle": 180, "speed": 10 }');
  await panel.getByRole('button', { name: 'ゴールを送る' }).click();
  await expect(panel.getByLabel('フィードバック', { exact: true })).toContainText('"remaining"');
  await kairos.button('サーボ arm を削除').click();

  await expect(status).toHaveText('中断 (ABORTED)');
  await expect(panel.getByLabel('結果', { exact: true })).toContainText('"angle"');

  const action = panel.getByRole('combobox', { name: 'アクション' });
  await expect(action.locator('option', { hasText: '/servos/hand/move' })).toBeAttached();
  await action.selectOption('/servos/hand/move');
  await panel.getByRole('button', { name: 'ゴールを送る' }).click();
  await expect(status).toHaveText('成功 (SUCCEEDED)');
});

test('a goal the servo cannot reach is refused', async ({ kairos }) => {
  const panel = await openMove(kairos);

  await panel.getByRole('textbox', { name: 'ゴール (JSON)' }).fill('{ "angle": 200 }');
  await panel.getByRole('button', { name: 'ゴールを送る' }).click();

  await expect(panel.getByTestId('action-status')).toHaveText('失敗');
  await expect(panel.getByRole('alert')).toContainText(MOVE);
  await expect(kairos.servo('arm').getByTestId('servo-angle')).toHaveText('実際の角度: 90°');
  await expect(panel.getByRole('button', { name: 'ゴールを送る' })).toBeEnabled();
});
