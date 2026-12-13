import { recordedAt } from '../src/workbench/recording';
import { chooseMenuItem, expect, test } from './fixtures';

const x = (transform: string | null) => Number(/translate\((-?[\d.e-]+) /.exec(transform ?? '')?.[1] ?? Number.NaN);

test('a recorded run is replayed beside the one now, and is there again after the app is reloaded', async ({ kairos, electronApp }) => {
  test.setTimeout(150_000);
  await chooseMenuItem(electronApp, 'sample-drive');
  await expect(kairos.page.getByRole('status').first()).toContainText('サンプル「走行テスト」を読み込みました', { timeout: 30_000 });
  let panel = await kairos.openTab('走行環境');
  let section = panel.getByRole('region', { name: '走行の記録' });

  // The volume keeps what was recorded before this test too: only its own may be used and removed.
  const ids = () =>
    kairos.page.evaluate(async () => {
      const result = await window.kairos!.bags.list();
      return result.ok ? result.recordings.map(({ id }) => id) : [];
    });
  const before = new Set(await ids());

  // The sample drives off at once. Were it still on its way, its hit could be taken for that of the recorded run.
  const bases = panel.getByRole('row', { name: /^rover/ });
  await expect(bases).toContainText('1 回', { timeout: 15_000 });

  // A run with the stop distance of the sample, which ends at the pillar.
  await section.getByRole('button', { name: '記録を始める' }).click();
  await expect(section.getByRole('status')).toContainText('記録しています', { timeout: 20_000 });
  await panel.getByRole('button', { name: '最初の位置に戻す' }).click();
  await expect(bases).toContainText('0 回');
  await expect(bases).toContainText('1 回', { timeout: 15_000 });
  await section.getByRole('button', { name: '記録を終える' }).click();
  // The recording is in a volume, so a window that starts anew has it too, also while it is being closed.
  await kairos.page.reload();
  await expect(kairos.diffDrive('rover')).toBeVisible({ timeout: 30_000 });
  panel = await kairos.openTab('走行環境');
  section = panel.getByRole('region', { name: '走行の記録' });
  const [id, ...others] = (await ids()).filter((one) => !before.has(one));
  expect(others).toEqual([]);
  const name = recordedAt(id);
  // Closed properly, though the window went away right after the button was pressed.
  await expect(section.getByRole('row', { name: new RegExp(name) })).toContainText(/停止距離 20 cm.*\d+\.\d 秒/);

  // Now the base stops well before the pillar, and the recorded one still runs into it.
  await kairos.setRange('しきい値', 70);
  await panel.getByRole('button', { name: '最初の位置に戻す' }).click();
  await section.getByRole('button', { name: `${name} の記録を再生` }).click();
  await expect(section.getByRole('status')).toContainText('再生しています');
  // To its end: it begins with the base still at the pillar, before it was put back to the start.
  await expect(section.getByRole('status')).toHaveCount(0, { timeout: 40_000 });
  await expect(section.getByText(/rover: 最小のすき間 0\.0 cm・衝突 1 回/)).toBeVisible();
  await expect(panel.getByRole('row', { name: /^rover/ })).toContainText('0 回');
  const now = x(await panel.getByTestId('world-base-rover').getAttribute('transform'));
  const then = x(await panel.getByTestId('world-replay-rover').getAttribute('transform'));
  expect(then).toBeGreaterThan(now + 0.2);
  await expect(panel.getByTestId('world-replay-pillar-1')).toHaveAttribute('cx', '1.5');

  await section.getByRole('button', { name: '図から消す' }).click();
  await expect(panel.getByTestId('world-replay-rover')).toHaveCount(0);

  await section.getByRole('button', { name: `${name} の記録を削除` }).click();
  await section.getByRole('button', { name: '元に戻せません。削除する' }).click();
  await expect(section.getByRole('button', { name: `${name} の記録を再生` })).toHaveCount(0);
});
