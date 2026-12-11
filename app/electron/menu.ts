import type { MenuItemConstructorOptions } from 'electron';

const separator: MenuItemConstructorOptions = { type: 'separator' };

/**
 * The application menu in Japanese. Each item keeps the role Electron gives it, so it does what
 * the standard item does (and keeps its shortcut); only the labels change. On macOS the first menu
 * is the app menu named after the app.
 */
export function menuTemplate(appName: string, platform: NodeJS.Platform): MenuItemConstructorOptions[] {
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
