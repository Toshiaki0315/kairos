import { expect, test } from './fixtures';

// What sets real devices apart from ideal ones: noise and delay in a sensor, inertia in what moves.

test('an ultrasonic sensor with noise reads around the distance, and exactly again without it', async ({ kairos }) => {
  await kairos.addDevice('ultrasonic', 'rear');
  const range = kairos.ultrasonic('rear').getByTestId('ultrasonic-range-rear');
  await expect(range).toHaveText('1.000 m');

  await kairos.setRange('超音波距離センサー rear のノイズ', 5);
  const seen = new Set<string>();
  await expect
    .poll(async () => {
      seen.add((await range.textContent()) ?? '');
      return seen.size;
    })
    .toBeGreaterThan(4);

  await kairos.setRange('超音波距離センサー rear のノイズ', 0);
  await expect(range).toHaveText('1.000 m');
});

test('a delayed ultrasonic sensor tells of a change later', async ({ kairos }) => {
  await kairos.addDevice('ultrasonic', 'rear');
  const range = kairos.ultrasonic('rear').getByTestId('ultrasonic-range-rear');
  await expect(range).toHaveText('1.000 m');
  await kairos.setRange('超音波距離センサー rear の遅れ', 1);
  // Nothing comes while the first late reading is on its way.
  await kairos.page.waitForTimeout(1200);

  await kairos.setRange('超音波距離センサー rear の距離', 35);

  await kairos.page.waitForTimeout(400);
  await expect(range).toHaveText('1.000 m', { timeout: 1 });
  await expect(range).toHaveText('0.350 m');
});

test('a motor and a base with a limited acceleration gather speed instead of having it at once', async ({ kairos }) => {
  await kairos.setRange('距離センサー front の距離', 10);
  const speed = kairos.page.getByRole('region', { name: 'DC モーター main' }).getByTestId('motor-actual-speed');
  await expect(speed).toHaveText('実際の速度: 0.00');
  await kairos.setRange('DC モーター main の加速の限界', 0.2);

  await kairos.setRange('距離センサー front の距離', 80);
  await expect(speed).toHaveText(/実際の速度: 0\.([1-3]\d|4[0-8])/);
  await expect(speed).toHaveText('実際の速度: 0.50');

  await kairos.addDevice('diff_drive', 'rover');
  const twist = kairos.diffDrive('rover').getByTestId('diff-twist-rover');
  await expect(twist).toHaveText('前進 0.50 m/s・曲がる 0.00 rad/s');
  await kairos.setRange('差動二輪 rover の加速の限界', 0.2);
  await kairos.setRange('距離センサー front の距離', 10);
  await expect(twist).toHaveText(/前進 0\.([1-3]\d|4[0-8]) m\/s/);
  await expect(twist).toHaveText('前進 0.00 m/s・曲がる 0.00 rad/s');
});
