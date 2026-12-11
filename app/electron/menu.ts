import type { MenuItemConstructorOptions } from 'electron';

const separator: MenuItemConstructorOptions = { type: 'separator' };

/** What the file menu does: the renderer carries these out, since it talks to ROS. */
export interface FileMenuActions {
  openSetup(): void;
  saveSetup(): void;
  openSample(id: string): void;
  openRecent(path: string): void;
  clearRecent(): void;
  /** The setup files used recently, newest first. */
  recent: readonly string[];
  /** The sample setups, in the order the menu lists them. */
  samples: readonly { id: string; title: string }[];
}

const fileName = (path: string) => path.split(/[\\/]/).pop() ?? path;
const folderName = (path: string) => path.split(/[\\/]/).slice(-2, -1)[0] ?? '';

/** The menu label of each recent setup: its file name, with its folder where two share a name. */
export function recentLabels(paths: readonly string[]): string[] {
  const names = paths.map(fileName);
  return paths.map((path, i) =>
    names.filter((name) => name === names[i]).length > 1 ? `${names[i]}（${folderName(path)}）` : names[i],
  );
}

/**
 * The application menu in Japanese. Each item keeps the role Electron gives it, so it does what
 * the standard item does (and keeps its shortcut); only the labels change. On macOS the first menu
 * is the app menu named after the app.
 */
export function menuTemplate(
  appName: string,
  platform: NodeJS.Platform,
  file: FileMenuActions,
): MenuItemConstructorOptions[] {
  const mac = platform === 'darwin';
  const appMenu: MenuItemConstructorOptions = {
    label: appName,
    role: 'appMenu',
    submenu: [
      { label: `${appName} について`, role: 'about' },
      separator,
      { label: 'サービス', role: 'services' },
      separator,
      { label: `${appName} を非表示`, role: 'hide' },
      { label: 'ほかを非表示', role: 'hideOthers' },
      { label: 'すべてを表示', role: 'unhide' },
      separator,
      { label: `${appName} を終了`, role: 'quit' },
    ],
  };
  const fileMenu: MenuItemConstructorOptions = {
    label: 'ファイル',
    submenu: [
      { id: 'setup-open', label: '組み合わせを開く…', accelerator: 'CmdOrCtrl+O', click: () => file.openSetup() },
      {
        label: '最近使った組み合わせ',
        submenu: [
          ...(file.recent.length === 0
            ? [{ label: '（なし）', enabled: false }]
            : recentLabels(file.recent).map((label, i) => ({
                id: `recent-${i}`,
                label,
                click: () => file.openRecent(file.recent[i]),
              }))),
          separator,
          { id: 'recent-clear', label: '一覧を消す', enabled: file.recent.length > 0, click: () => file.clearRecent() },
        ],
      },
      { id: 'setup-save', label: '組み合わせを保存…', accelerator: 'CmdOrCtrl+S', click: () => file.saveSetup() },
      {
        label: 'サンプルを開く',
        submenu: file.samples.map(({ id, title }) => ({
          id: `sample-${id}`,
          label: title,
          click: () => file.openSample(id),
        })),
      },
      separator,
      { label: 'ウインドウを閉じる', role: 'close' },
      ...(mac ? [] : [separator, { label: '終了', role: 'quit' } as MenuItemConstructorOptions]),
    ],
  };
  const editMenu: MenuItemConstructorOptions = {
    label: '編集',
    submenu: [
      { label: '取り消す', role: 'undo' },
      { label: 'やり直す', role: 'redo' },
      separator,
      { label: 'カット', role: 'cut' },
      { label: 'コピー', role: 'copy' },
      { label: 'ペースト', role: 'paste' },
      { label: '削除', role: 'delete' },
      { label: 'すべてを選択', role: 'selectAll' },
    ],
  };
  const viewMenu: MenuItemConstructorOptions = {
    label: '表示',
    submenu: [
      { label: '再読み込み', role: 'reload' },
      { label: '強制的に再読み込み', role: 'forceReload' },
      { label: '開発者ツール', role: 'toggleDevTools' },
      separator,
      { label: '実際のサイズ', role: 'resetZoom' },
      { label: '拡大', role: 'zoomIn' },
      { label: '縮小', role: 'zoomOut' },
      separator,
      { label: 'フルスクリーンにする', role: 'togglefullscreen' },
    ],
  };
  const windowMenu: MenuItemConstructorOptions = {
    label: 'ウインドウ',
    // On macOS this role also makes it the menu that lists the open windows.
    role: 'window',
    submenu: mac
      ? [
          { label: 'しまう', role: 'minimize' },
          { label: '拡大/縮小', role: 'zoom' },
          separator,
          { label: 'すべてを手前に移動', role: 'front' },
        ]
      : [{ label: 'しまう', role: 'minimize' }],
  };
  return [...(mac ? [appMenu] : []), fileMenu, editMenu, viewMenu, windowMenu];
}
