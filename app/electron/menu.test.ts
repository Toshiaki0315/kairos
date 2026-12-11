import type { MenuItemConstructorOptions } from 'electron';
import { describe, expect, it } from 'vitest';
import { menuTemplate } from './menu';

type Item = MenuItemConstructorOptions;

/** Each menu as its label and the label or separator of each of its items. */
function outline(template: Item[]) {
  return template.map((menu) => [
    menu.label,
    (menu.submenu as Item[]).map((item) => (item.type === 'separator' ? '---' : item.label)),
  ]);
}

const find = (template: Item[], label: string): Item | undefined =>
  template.flatMap((menu) => menu.submenu as Item[]).find((item) => item.label === label);

describe('menuTemplate', () => {
  it('puts the app menu first on macOS, named after the app, with every menu in Japanese', () => {
    expect(outline(menuTemplate('KaiRos', 'darwin'))).toEqual([
      [
        'KaiRos',
        ['KaiRos について', '---', 'サービス', '---', 'KaiRos を非表示', 'ほかを非表示', 'すべてを表示', '---', 'KaiRos を終了'],
      ],
      ['ファイル', ['ウインドウを閉じる']],
      ['編集', ['取り消す', 'やり直す', '---', 'カット', 'コピー', 'ペースト', '削除', 'すべてを選択']],
      [
        '表示',
        ['再読み込み', '強制的に再読み込み', '開発者ツール', '---', '実際のサイズ', '拡大', '縮小', '---', 'フルスクリーンにする'],
      ],
      ['ウインドウ', ['しまう', '拡大/縮小', '---', 'すべてを手前に移動']],
    ]);
  });

  it('keeps what each item does to the roles Electron and macOS know', () => {
    const template = menuTemplate('KaiRos', 'darwin');
    expect(template[0].role).toBe('appMenu');
    expect(template.find((menu) => menu.label === 'ウインドウ')?.role).toBe('window');
    expect(find(template, 'KaiRos について')?.role).toBe('about');
    expect(find(template, 'サービス')?.role).toBe('services');
    expect(find(template, 'KaiRos を終了')?.role).toBe('quit');
    expect(find(template, 'ウインドウを閉じる')?.role).toBe('close');
    expect(find(template, '取り消す')?.role).toBe('undo');
    expect(find(template, 'ペースト')?.role).toBe('paste');
    expect(find(template, 'すべてを選択')?.role).toBe('selectAll');
    expect(find(template, '開発者ツール')?.role).toBe('toggleDevTools');
    expect(find(template, 'フルスクリーンにする')?.role).toBe('togglefullscreen');
    expect(find(template, 'しまう')?.role).toBe('minimize');
  });

  it('has no app menu elsewhere, where quitting is in the file menu', () => {
    const template = menuTemplate('KaiRos', 'linux');
    expect(outline(template).map(([label]) => label)).toEqual(['ファイル', '編集', '表示', 'ウインドウ']);
    expect(outline(template)[0]).toEqual(['ファイル', ['ウインドウを閉じる', '---', '終了']]);
    expect(find(template, '終了')?.role).toBe('quit');
    expect(find(template, 'サービス')).toBeUndefined();
    // Zooming a window and bringing all to the front exist only on macOS.
    expect(outline(template)[3]).toEqual(['ウインドウ', ['しまう']]);
  });
});
