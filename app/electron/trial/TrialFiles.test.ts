import { describe, expect, it, vi } from 'vitest';
import { TrialFiles, type TrialSaveDialog } from './TrialFiles';

function make(showSaveDialog: TrialSaveDialog = vi.fn(async () => ({ canceled: false, filePath: '/lab/first.csv' }))) {
  const writeFile = vi.fn(async () => {});
  return { files: new TrialFiles(showSaveDialog, writeFile, () => '/docs'), showSaveDialog, writeFile };
}

describe('TrialFiles', () => {
  it('asks where to save, offering a CSV file in the documents folder, and writes the text there', async () => {
    const { files, showSaveDialog, writeFile } = make();

    await expect(files.save('a,b\r\n')).resolves.toEqual({ ok: true, path: '/lab/first.csv' });

    expect(showSaveDialog).toHaveBeenCalledWith({
      title: '試験の結果を保存',
      defaultPath: '/docs/kairos-trial.csv',
      filters: [{ name: 'CSV', extensions: ['csv'] }],
    });
    expect(writeFile).toHaveBeenCalledWith('/lab/first.csv', 'a,b\r\n');
  });

  it('offers the same folder the next time, but not the same file, so that no result is lost', async () => {
    const { files, showSaveDialog } = make();
    await files.save('1');

    await files.save('2');

    expect(vi.mocked(showSaveDialog).mock.calls[1][0].defaultPath).toBe('/lab/kairos-trial.csv');
  });

  it('writes nothing when the dialog is canceled, and says why a file could not be written', async () => {
    const canceled = make(vi.fn(async () => ({ canceled: true })));
    await expect(canceled.files.save('1')).resolves.toEqual({ ok: false, canceled: true });
    expect(canceled.writeFile).not.toHaveBeenCalled();

    const { files, writeFile } = make();
    writeFile.mockRejectedValueOnce(new Error('EACCES: permission denied'));
    await expect(files.save('1')).resolves.toEqual({ ok: false, error: 'EACCES: permission denied' });
  });
});
