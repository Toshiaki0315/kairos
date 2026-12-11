import type { MenuItemConstructorOptions } from 'electron';
import { describe, expect, it, vi } from 'vitest';
import { menuTemplate, recentLabels, type FileMenuActions } from './menu';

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

function actions(recent: string[] = []): FileMenuActions {
  return {
    openSetup: vi.fn(),
    saveSetup: vi.fn(),
    openSample: vi.fn(),
    openRecent: vi.fn(),
    clearRecent: vi.fn(),
    recent,
    samples: [
      { id: 'arm', title: 'アームロボット' },
      { id: 'drone', title: 'ドローン' },
    ],
  };
}

const click = (item: Item | undefined) =>
  (item?.click as unknown as () => void)();

describe('menuTemplate', () => {
  it('puts the app menu first on macOS, named after the app, with every menu in Japanese', () => {
    expect(outline(menuTemplate('KaiRos', 'darwin', actions()))).toEqual([
      [
        'KaiRos',
        ['KaiRos について', '---', 'サービス', '---', 'KaiRos を非表示', 'ほかを非表示', 'すべてを表示', '---', 'KaiRos を終了'],
      ],
      ['ファイル', ['組み合わせを開く…', '最近使った組み合わせ', '組み合わせを保存…', 'サンプルを開く', '---', 'ウインドウを閉じる']],
      ['編集', ['取り消す', 'やり直す', '---', 'カット', 'コピー', 'ペースト', '削除', 'すべてを選択']],
      [
        '表示',
        ['再読み込み', '強制的に再読み込み', '開発者ツール', '---', '実際のサイズ', '拡大', '縮小', '---', 'フルスクリーンにする'],
      ],
      ['ウインドウ', ['しまう', '拡大/縮小', '---', 'すべてを手前に移動']],
    ]);
  });

  it('keeps what each item does to the roles Electron and macOS know', () => {
    const template = menuTemplate('KaiRos', 'darwin', actions());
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
    const template = menuTemplate('KaiRos', 'linux', actions());
    expect(outline(template).map(([label]) => label)).toEqual(['ファイル', '編集', '表示', 'ウインドウ']);
    expect(outline(template)[0]).toEqual([
      'ファイル',
      ['組み合わせを開く…', '最近使った組み合わせ', '組み合わせを保存…', 'サンプルを開く', '---', 'ウインドウを閉じる', '---', '終了'],
    ]);
    expect(find(template, '終了')?.role).toBe('quit');
    expect(find(template, 'サービス')).toBeUndefined();
    // Zooming a window and bringing all to the front exist only on macOS.
    expect(outline(template)[3]).toEqual(['ウインドウ', ['しまう']]);
  });

  it('opens and saves setups from the file menu, with the usual shortcuts', () => {
    const file = actions();
    const template = menuTemplate('KaiRos', 'darwin', file);

    const open = find(template, '組み合わせを開く…');
    const save = find(template, '組み合わせを保存…');
    expect(open).toMatchObject({ id: 'setup-open', accelerator: 'CmdOrCtrl+O' });
    expect(save).toMatchObject({ id: 'setup-save', accelerator: 'CmdOrCtrl+S' });
    click(open);
    click(save);
    expect(file.openSetup).toHaveBeenCalledTimes(1);
    expect(file.saveSetup).toHaveBeenCalledTimes(1);
  });

  it('lists the sample setups under サンプルを開く, each opening its own', () => {
    const file = actions();
    const samples = find(menuTemplate('KaiRos', 'darwin', file), 'サンプルを開く')?.submenu as Item[];

    expect(samples.map((item) => [item.id, item.label])).toEqual([
      ['sample-arm', 'アームロボット'],
      ['sample-drone', 'ドローン'],
    ]);
    click(samples[1]);
    expect(file.openSample).toHaveBeenCalledWith('drone');
  });

  it('lists the setups used recently, newest first, each opening its own, and can clear the list', () => {
    const file = actions(['/docs/lab.json', '/docs/home.json']);
    const recent = find(menuTemplate('KaiRos', 'darwin', file), '最近使った組み合わせ')?.submenu as Item[];

    expect(recent.map((item) => (item.type === 'separator' ? '---' : [item.id, item.label]))).toEqual([
      ['recent-0', 'lab.json'],
      ['recent-1', 'home.json'],
      '---',
      ['recent-clear', '一覧を消す'],
    ]);
    click(recent[1]);
    expect(file.openRecent).toHaveBeenCalledWith('/docs/home.json');
    click(recent[3]);
    expect(file.clearRecent).toHaveBeenCalled();
  });

  it('says the list is empty, with nothing to clear', () => {
    const recent = find(menuTemplate('KaiRos', 'darwin', actions()), '最近使った組み合わせ')?.submenu as Item[];

    expect(recent.map((item) => (item.type === 'separator' ? '---' : [item.label, item.enabled]))).toEqual([
      ['（なし）', false],
      '---',
      ['一覧を消す', false],
    ]);
  });
});

describe('recentLabels', () => {
  it('names each setup by its file, and by its folder too where two files share a name', () => {
    expect(recentLabels(['/docs/a/lab.json', '/docs/home.json', '/docs/b/lab.json'])).toEqual([
      'lab.json（a）',
      'home.json',
      'lab.json（b）',
    ]);
    expect(recentLabels(['C:\\docs\\lab.json'])).toEqual(['lab.json']);
  });
});
