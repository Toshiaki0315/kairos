import path from 'node:path';
import { errorMessage } from '../errorMessage';
import type { FileSaveResult } from '../ipc';

const FILE_NAME = 'kairos-trial.csv';

/** The part of Electron's dialog module TrialFiles uses, so tests can play it. */
export type TrialSaveDialog = (options: {
  title: string;
  defaultPath: string;
  filters: { name: string; extensions: string[] }[];
}) => Promise<{ canceled: boolean; filePath?: string }>;

/** Saves the results of a trial where the user picks; the renderer never names a path itself. */
export class TrialFiles {
  private lastFolder: string | null = null;

  constructor(
    private readonly showSaveDialog: TrialSaveDialog,
    private readonly writeFile: (file: string, text: string) => Promise<void>,
    private readonly documentsDir: () => string,
  ) {}

  async save(csv: string): Promise<FileSaveResult> {
    const picked = await this.showSaveDialog({
      title: '試験の結果を保存',
      defaultPath: path.join(this.lastFolder ?? this.documentsDir(), FILE_NAME),
      filters: [{ name: 'CSV', extensions: ['csv'] }],
    });
    if (picked.canceled || !picked.filePath) return { ok: false, canceled: true };
    try {
      await this.writeFile(picked.filePath, csv);
    } catch (e) {
      return { ok: false, error: errorMessage(e) };
    }
    this.lastFolder = path.dirname(picked.filePath);
    return { ok: true, path: picked.filePath };
  }
}
