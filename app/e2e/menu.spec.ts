import { expect, test } from './fixtures';

// The application menu is in Japanese, named after the app.

test('the menus are in Japanese', async ({ kairos, electronApp }) => {
  await kairos.waitUntilReady();
  const labels = await electronApp.evaluate(({ Menu }) =>
    (Menu.getApplicationMenu()?.items ?? []).map((menu) => [menu.label, menu.submenu?.items.map((item) => item.label)]),
  );
  const menus = labels.map(([label]) => label);
  expect(menus).toEqual(
    process.platform === 'darwin'
      ? ['KaiRos', 'ファイル', '編集', '表示', 'ウインドウ']
      : ['ファイル', '編集', '表示', 'ウインドウ'],
  );
  expect(labels.find(([label]) => label === '編集')?.[1]).toContain('すべてを選択');
  expect(labels.find(([label]) => label === 'ファイル')?.[1]).toEqual(
    expect.arrayContaining(['組み合わせを開く…', '組み合わせを保存…', 'サンプルを開く']),
  );
});
