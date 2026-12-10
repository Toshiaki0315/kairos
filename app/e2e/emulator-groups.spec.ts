import { expect, test } from './fixtures';

// The Emulator groups its cards by what they do with data, and a group can be folded away.

test('the cards are grouped in the order the data flows, and a folded group keeps running', async ({ kairos }) => {
  await kairos.addDevice('switch', 'door');
  await kairos.addDevice('led', 'desk');
  const group = (title: string) => kairos.page.getByRole('region', { name: title, exact: true });
  const header = (title: string) => kairos.page.getByRole('button', { name: new RegExp(`^.?\\s*${title}`) });

  await expect(group('送る側').getByRole('region', { name: 'スイッチ door', exact: true })).toBeVisible();
  await expect(group('加工する').getByRole('region', { name: '安全制御', exact: true })).toBeVisible();
  await expect(group('受ける側').getByRole('region', { name: 'LED desk', exact: true })).toBeVisible();
  await expect(header('受ける側')).toContainText('2 台');

  // Senders above processors above receivers.
  const tops = await Promise.all(
    ['送る側', '加工する', '受ける側'].map(async (title) => (await group(title).boundingBox())!.y),
  );
  expect(tops).toEqual([...tops].sort((a, b) => a - b));

  await kairos.remap(kairos.led('desk'), 'LED desk の結線を変更', 'LED desk の入力トピック', '/switches/door/pressed');
  await header('受ける側').click();
  await expect(kairos.led('desk')).toBeHidden();
  await expect(kairos.motor('main')).toBeHidden();

  // The LED still listens while it is folded away.
  await kairos.button('スイッチ door を押す').click();
  await header('受ける側').click();
  await expect(kairos.led('desk').getByTestId('led-state')).toHaveText('点灯');
});
