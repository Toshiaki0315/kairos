import type { SetupOpenResult, SetupSaveResult } from '../ipc';
import { SETUP_FORMAT } from '../../src/emulator/setupFile';
import type { RecentSetups } from './RecentSetups';

/** A setup file is a short JSON list of devices; anything larger is not one. */
export const MAX_SETUP_BYTES = 1024 * 1024;
const DEFAULT_FILE_NAME = 'kairos-setup.json';
const FILTERS = [{ name: 'KaiRos の組み合わせ', extensions: ['json'] }];

/** The parts of Electron's dialog module SetupFiles uses, so tests can play them. */
export interface SetupDialogs {
  showSaveDialog(options: {
    title: string;
    defaultPath: string;
    filters: typeof FILTERS;
  }): Promise<{ canceled: boolean; filePath?: string }>;
  showOpenDialog(options: {
    title: string;
    defaultPath: string;
    properties: ['openFile'];
    filters: typeof FILTERS;
  }): Promise<{ canceled: boolean; filePaths: string[] }>;
}

export interface SetupFileSystem {
  writeFile(path: string, text: string): Promise<void>;
  readFile(path: string): Promise<string>;
  /** The size of the file in bytes. */
  size(path: string): Promise<number>;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Whether the text says it is a setup; the window checks the rest of it. */
function isSetup(text: string): boolean {
  try {
    const data: unknown = JSON.parse(text);
    return typeof data === 'object' && data !== null && (data as { format?: unknown }).format === SETUP_FORMAT;
  } catch {
    return false;
  }
}

/**
 * Saves and opens setup files (the devices running and their parameters) where the user picks.
 * The renderer gets only the text; it never names a path itself.
 */
export class SetupFiles {
  private lastPath: string | null = null;

  constructor(
    private readonly dialogs: SetupDialogs,
    private readonly fs: SetupFileSystem,
    private readonly documentsDir: () => string,
    /** Lists each file saved or opened, for the file menu to open again. */
    private readonly recent?: RecentSetups,
  ) {}

  async save(text: string): Promise<SetupSaveResult> {
    const picked = await this.dialogs.showSaveDialog({
      title: '組み合わせを保存',
      defaultPath: this.lastPath ?? `${this.documentsDir()}/${DEFAULT_FILE_NAME}`,
      filters: FILTERS,
    });
    if (picked.canceled || !picked.filePath) return { ok: false, canceled: true };
    try {
      await this.fs.writeFile(picked.filePath, text);
    } catch (e) {
      return { ok: false, error: message(e) };
    }
    await this.used(picked.filePath);
    return { ok: true, path: picked.filePath };
  }

  async open(): Promise<SetupOpenResult> {
    const picked = await this.dialogs.showOpenDialog({
      title: '組み合わせを読み込む',
      defaultPath: this.lastPath ?? this.documentsDir(),
      properties: ['openFile'],
      filters: FILTERS,
    });
    const path = picked.filePaths[0];
    if (picked.canceled || !path) return { ok: false, canceled: true };
    return this.read(path);
  }

  /**
   * Opens a file of the recent list without asking. The window names the file, so only one on the
   * list is read; one that cannot be read is taken off it.
   */
  async openRecent(path: string): Promise<SetupOpenResult> {
    if (!this.recent?.has(path)) return { ok: false, error: '最近使った組み合わせにないファイルです' };
    const result = await this.read(path);
    if (!result.ok && 'error' in result) {
      await this.recent.remove(path);
      return { ok: false, error: `${result.error}（一覧から外しました）` };
    }
    return result;
  }

  /** Opens a file dropped on the window; the preload script takes its path from the drop itself. */
  openDropped(path: string): Promise<SetupOpenResult> {
    return this.read(path);
  }

  private async read(path: string): Promise<SetupOpenResult> {
    try {
      if ((await this.fs.size(path)) > MAX_SETUP_BYTES) return { ok: false, error: '大きすぎるファイルです（1 MB まで）' };
      const text = await this.fs.readFile(path);
      // Any file can be dropped on the window; one that is no setup is not offered again.
      if (isSetup(text)) await this.used(path);
      return { ok: true, path, text };
    } catch (e) {
      return { ok: false, error: message(e) };
    }
  }

  private async used(path: string): Promise<void> {
    this.lastPath = path;
    await this.recent?.add(path);
  }
}
