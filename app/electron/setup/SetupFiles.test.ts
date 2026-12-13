import { describe, expect, it, vi } from 'vitest';
import { RecentSetups } from './RecentSetups';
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
  const recent = new RecentSetups({ read: async () => null, write: async () => {} });
  return { files: new SetupFiles(d, fs, () => '/docs', recent), fs, dialogs: d, recent };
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

describe('the setups used recently', () => {
  it('lists a setup once it was saved or opened, not when that failed or was canceled', async () => {
    const { files, recent } = make();
    await files.save('{}\n');
    expect(recent.list()).toEqual(['/docs/lab.json']);

    const other = make({ showOpenDialog: vi.fn(async () => ({ canceled: false, filePaths: ['/docs/other.json'] })) });
    await other.files.open();
    expect(other.recent.list()).toEqual(['/docs/other.json']);

    const failing = make({}, { writeFile: vi.fn(async () => Promise.reject(new Error('EACCES'))) });
    await failing.files.save('{}\n');
    const canceled = make({ showOpenDialog: vi.fn(async () => ({ canceled: true, filePaths: [] })) });
    await canceled.files.open();
    expect([...failing.recent.list(), ...canceled.recent.list()]).toEqual([]);
  });

  it('opens a setup of the list without asking, and puts it first', async () => {
    const { files, recent, dialogs } = make();
    await recent.add('/docs/a.json');
    await recent.add('/docs/b.json');

    await expect(files.openRecent('/docs/a.json')).resolves.toEqual({
      ok: true,
      path: '/docs/a.json',
      text: '{"format":"kairos-setup"}',
    });
    expect(dialogs.showOpenDialog).not.toHaveBeenCalled();
    expect(recent.list()).toEqual(['/docs/a.json', '/docs/b.json']);
  });

  it('opens only what is on the list, so the window cannot name any file', async () => {
    const { files, fs } = make();

    await expect(files.openRecent('/etc/passwd')).resolves.toEqual({
      ok: false,
      error: '最近使った組み合わせにないファイルです',
    });
    expect(fs.readFile).not.toHaveBeenCalled();
  });

  it('takes a setup that cannot be read off the list, and says so', async () => {
    const { files, recent } = make({}, { size: vi.fn(async () => Promise.reject(new Error('ENOENT: no such file'))) });
    await recent.add('/docs/gone.json');

    await expect(files.openRecent('/docs/gone.json')).resolves.toEqual({
      ok: false,
      error: 'ENOENT: no such file（一覧から外しました）',
    });
    expect(recent.list()).toEqual([]);
  });
});

describe('SetupFiles.openDropped', () => {
  it('reads a file dropped on the window without asking, and lists it as used recently', async () => {
    const { files, dialogs, recent } = make();

    await expect(files.openDropped('/docs/dropped.json')).resolves.toEqual({
      ok: true,
      path: '/docs/dropped.json',
      text: '{"format":"kairos-setup"}',
    });
    expect(dialogs.showOpenDialog).not.toHaveBeenCalled();
    expect(recent.list()).toEqual(['/docs/dropped.json']);
  });

  it('refuses a dropped file too big to be a setup, without reading or listing it', async () => {
    const { files, fs, recent } = make({}, { size: vi.fn(async () => MAX_SETUP_BYTES + 1) });

    await expect(files.openDropped('/docs/movie.json')).resolves.toEqual({ ok: false, error: '大きすぎるファイルです（1 MB まで）' });
    expect(fs.readFile).not.toHaveBeenCalled();
    expect(recent.list()).toEqual([]);
  });
});

describe('a file that is not a setup', () => {
  it('is handed over for the window to say so, but is not listed as used recently nor offered next time', async () => {
    const { files, recent, dialogs } = make({}, { readFile: vi.fn(async () => 'shopping list\n') });

    await expect(files.openDropped('/docs/notes.txt')).resolves.toEqual({ ok: true, path: '/docs/notes.txt', text: 'shopping list\n' });
    await files.open();

    expect(recent.list()).toEqual([]);
    expect(vi.mocked(dialogs.showOpenDialog).mock.calls[0][0]).toMatchObject({ defaultPath: '/docs' });
  });

  it('is not one either when it is JSON of another kind', async () => {
    const { files, recent } = make({}, { readFile: vi.fn(async () => '{"format":"something-else"}') });

    await files.openDropped('/docs/package.json');

    expect(recent.list()).toEqual([]);
  });
});
