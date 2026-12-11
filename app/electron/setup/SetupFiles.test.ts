import { describe, expect, it, vi } from 'vitest';
import { MAX_SETUP_BYTES, SetupFiles, type SetupDialogs, type SetupFileSystem } from './SetupFiles';

function make(dialogs: Partial<SetupDialogs> = {}, files: Partial<SetupFileSystem> = {}) {
  const fs: SetupFileSystem = {
    writeFile: vi.fn(async () => {}),
    readFile: vi.fn(async () => '{"format":"kairos-setup"}'),
    size: vi.fn(async () => 100),
    ...files,
  };
  const d: SetupDialogs = {
    showSaveDialog: vi.fn(async () => ({ canceled: false, filePath: '/docs/lab.json' })),
    showOpenDialog: vi.fn(async () => ({ canceled: false, filePaths: ['/docs/lab.json'] })),
    ...dialogs,
  };
  return { files: new SetupFiles(d, fs, () => '/docs'), fs, dialogs: d };
}

describe('SetupFiles.save', () => {
  it('asks where to save, offering a JSON file in the documents folder, and writes the text there', async () => {
    const { files, fs, dialogs } = make();

    await expect(files.save('{}\n')).resolves.toEqual({ ok: true, path: '/docs/lab.json' });

    expect(dialogs.showSaveDialog).toHaveBeenCalledWith(
      expect.objectContaining({
        defaultPath: '/docs/kairos-setup.json',
        filters: [{ name: 'KaiRos の組み合わせ', extensions: ['json'] }],
      }),
    );
    expect(fs.writeFile).toHaveBeenCalledWith('/docs/lab.json', '{}\n');
  });

  it('offers the file it last saved or opened the next time', async () => {
    const { files, dialogs } = make();
    await files.save('{}\n');
    await files.save('{}\n');

    expect(vi.mocked(dialogs.showSaveDialog).mock.calls[1][0]).toMatchObject({ defaultPath: '/docs/lab.json' });
  });

  it('writes nothing when the dialog is canceled', async () => {
    const { files, fs } = make({ showSaveDialog: vi.fn(async () => ({ canceled: true })) });

    await expect(files.save('{}\n')).resolves.toEqual({ ok: false, canceled: true });
    expect(fs.writeFile).not.toHaveBeenCalled();
  });

  it('says why the file could not be written', async () => {
    const { files } = make({}, { writeFile: vi.fn(async () => Promise.reject(new Error('EACCES: permission denied'))) });

    await expect(files.save('{}\n')).resolves.toEqual({ ok: false, error: 'EACCES: permission denied' });
  });
});

describe('SetupFiles.open', () => {
  it('asks for one JSON file and reads its text', async () => {
    const { files, dialogs } = make();

    await expect(files.open()).resolves.toEqual({ ok: true, path: '/docs/lab.json', text: '{"format":"kairos-setup"}' });
    expect(dialogs.showOpenDialog).toHaveBeenCalledWith(
      expect.objectContaining({
        defaultPath: '/docs',
        properties: ['openFile'],
        filters: [{ name: 'KaiRos の組み合わせ', extensions: ['json'] }],
      }),
    );
  });

  it('reads nothing when the dialog is canceled', async () => {
    const { files, fs } = make({ showOpenDialog: vi.fn(async () => ({ canceled: true, filePaths: [] })) });

    await expect(files.open()).resolves.toEqual({ ok: false, canceled: true });
    expect(fs.readFile).not.toHaveBeenCalled();
  });

  it('refuses a file too big to be a setup, without reading it', async () => {
    const { files, fs } = make({}, { size: vi.fn(async () => MAX_SETUP_BYTES + 1) });

    await expect(files.open()).resolves.toEqual({ ok: false, error: '大きすぎるファイルです（1 MB まで）' });
    expect(fs.readFile).not.toHaveBeenCalled();
  });

  it('says why the file could not be read', async () => {
    const { files } = make({}, { size: vi.fn(async () => Promise.reject(new Error('ENOENT: no such file'))) });

    await expect(files.open()).resolves.toEqual({ ok: false, error: 'ENOENT: no such file' });
  });
});
