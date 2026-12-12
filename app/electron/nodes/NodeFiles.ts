import path from 'node:path';
import type { FileOpenResult, FileSaveResult } from '../ipc';
import { MAX_CODE_BYTES, NODE_NAME } from './PythonNodeRunner';

const FILTERS = [{ name: 'Python', extensions: ['py'] }];

/** The parts of Electron's dialog module NodeFiles uses, so tests can play them. */
export interface NodeDialogs {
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

export interface NodeFileSystem {
  writeFile(file: string, text: string): Promise<void>;
  readFile(file: string): Promise<Uint8Array>;
  /** The size of the file in bytes. */
  size(file: string): Promise<number>;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The text, or null when the bytes are not UTF-8. */
function decode(bytes: Uint8Array): string | null {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

/**
 * Saves the code of a node as a Python file, and reads such a file, where the user picks. The
 * renderer gets only the text; it never names a path itself.
 */
export class NodeFiles {
  private lastFolder: string | null = null;

  constructor(
    private readonly dialogs: NodeDialogs,
    private readonly fs: NodeFileSystem,
    private readonly documentsDir: () => string,
  ) {}

  async save(name: string, code: string): Promise<FileSaveResult> {
    if (!NODE_NAME.test(name)) return { ok: false, error: 'ファイル名にできない名前です' };
    const picked = await this.dialogs.showSaveDialog({
      title: 'ノードを保存',
      defaultPath: path.join(this.folder(), `${name}.py`),
      filters: FILTERS,
    });
    if (picked.canceled || !picked.filePath) return { ok: false, canceled: true };
    try {
      await this.fs.writeFile(picked.filePath, code);
    } catch (e) {
      return { ok: false, error: message(e) };
    }
    this.lastFolder = path.dirname(picked.filePath);
    return { ok: true, path: picked.filePath };
  }

  async open(): Promise<FileOpenResult> {
    const picked = await this.dialogs.showOpenDialog({
      title: 'ノードをファイルから追加',
      defaultPath: this.folder(),
      properties: ['openFile'],
      filters: FILTERS,
    });
    const file = picked.filePaths[0];
    if (picked.canceled || !file) return { ok: false, canceled: true };
    this.lastFolder = path.dirname(file);
    try {
      if ((await this.fs.size(file)) > MAX_CODE_BYTES) {
        return { ok: false, error: `大きすぎるファイルです（${MAX_CODE_BYTES / 1024} KiB まで）` };
      }
      const text = decode(await this.fs.readFile(file));
      return text === null ? { ok: false, error: 'UTF-8 のテキストではありません' } : { ok: true, path: file, text };
    } catch (e) {
      return { ok: false, error: message(e) };
    }
  }

  private folder(): string {
    return this.lastFolder ?? this.documentsDir();
  }
}
