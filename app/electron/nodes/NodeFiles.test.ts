import { describe, expect, it, vi } from 'vitest';
import { NodeFiles, type NodeDialogs, type NodeFileSystem } from './NodeFiles';
import { MAX_CODE_BYTES } from './PythonNodeRunner';

const FILTERS = [{ name: 'Python', extensions: ['py'] }];

function make(dialogs: Partial<NodeDialogs> = {}, files: Partial<NodeFileSystem> = {}) {
  const d: NodeDialogs = {
    showSaveDialog: vi.fn(async () => ({ canceled: false, filePath: '/robot/my_stopper.py' })),
    showOpenDialog: vi.fn(async () => ({ canceled: false, filePaths: ['/robot/avoider.py'] })),
    ...dialogs,
  };
  const fs: NodeFileSystem = {
    writeFile: vi.fn(async () => {}),
    readFile: vi.fn(async () => Buffer.from('print("止まる")\n', 'utf8')),
    size: vi.fn(async () => 100),
    ...files,
  };
  return { files: new NodeFiles(d, fs, () => '/docs'), dialogs: d, fs };
}

describe('NodeFiles.save', () => {
  it('asks where to save, offering the name of the node in the documents folder, and writes the code there', async () => {
    const { files, dialogs, fs } = make();

    await expect(files.save('my_stopper', 'print("止まる")\n')).resolves.toEqual({ ok: true, path: '/robot/my_stopper.py' });

    expect(dialogs.showSaveDialog).toHaveBeenCalledWith({ title: 'ノードを保存', defaultPath: '/docs/my_stopper.py', filters: FILTERS });
    expect(fs.writeFile).toHaveBeenCalledWith('/robot/my_stopper.py', 'print("止まる")\n');
  });

  it('offers the folder used last, also by the other dialog', async () => {
    const { files, dialogs } = make();
    await files.save('my_stopper', '1');
    await files.save('my_avoider', '2');
    await files.open();

    expect(vi.mocked(dialogs.showSaveDialog).mock.calls[1][0].defaultPath).toBe('/robot/my_avoider.py');
    expect(vi.mocked(dialogs.showOpenDialog).mock.calls[0][0].defaultPath).toBe('/robot');
  });

  it('does not let the window suggest a place through the name', async () => {
    const { files, dialogs } = make();

    for (const name of ['../../.zshrc', '/etc/hosts', 'a/b', '']) {
      await expect(files.save(name, '1')).resolves.toMatchObject({ ok: false, error: expect.any(String) });
    }
    expect(dialogs.showSaveDialog).not.toHaveBeenCalled();
  });

  it('writes nothing when the dialog is canceled, and says why a file could not be written', async () => {
    const canceled = make({ showSaveDialog: vi.fn(async () => ({ canceled: true })) });
    await expect(canceled.files.save('my_node', '1')).resolves.toEqual({ ok: false, canceled: true });
    expect(canceled.fs.writeFile).not.toHaveBeenCalled();

    const failing = make({}, { writeFile: vi.fn(async () => Promise.reject(new Error('EACCES: permission denied'))) });
    await expect(failing.files.save('my_node', '1')).resolves.toEqual({ ok: false, error: 'EACCES: permission denied' });
  });
});

describe('NodeFiles.open', () => {
  it('asks for one Python file and reads its text', async () => {
    const { files, dialogs } = make();

    await expect(files.open()).resolves.toEqual({ ok: true, path: '/robot/avoider.py', text: 'print("止まる")\n' });

    expect(dialogs.showOpenDialog).toHaveBeenCalledWith({
      title: 'ノードをファイルから追加',
      defaultPath: '/docs',
      properties: ['openFile'],
      filters: FILTERS,
    });
  });

  it('refuses code longer than a node may have, without reading it', async () => {
    const tooLong = make({}, { size: vi.fn(async () => MAX_CODE_BYTES + 1) });
    await expect(tooLong.files.open()).resolves.toEqual({ ok: false, error: '大きすぎるファイルです（64 KiB まで）' });
    expect(tooLong.fs.readFile).not.toHaveBeenCalled();

    await expect(make({}, { size: vi.fn(async () => MAX_CODE_BYTES) }).files.open()).resolves.toMatchObject({ ok: true });
  });

  it('refuses a file that is not UTF-8, rather than show it garbled', async () => {
    const shiftJis = Buffer.from([0x23, 0x20, 0x8e, 0x7e, 0x82, 0xdc, 0x82, 0xe9]);
    const { files } = make({}, { readFile: vi.fn(async () => shiftJis) });

    await expect(files.open()).resolves.toEqual({ ok: false, error: 'UTF-8 のテキストではありません' });
  });

  it('leaves out the mark some editors put in front', async () => {
    const { files } = make({}, { readFile: vi.fn(async () => Buffer.from([0xef, 0xbb, 0xbf, 0x31])) });

    await expect(files.open()).resolves.toMatchObject({ text: '1' });
  });

  it('reads nothing when the dialog is canceled, and says why a file could not be read', async () => {
    const canceled = make({ showOpenDialog: vi.fn(async () => ({ canceled: true, filePaths: [] })) });
    await expect(canceled.files.open()).resolves.toEqual({ ok: false, canceled: true });
    expect(canceled.fs.readFile).not.toHaveBeenCalled();

    const gone = make({}, { size: vi.fn(async () => Promise.reject(new Error('ENOENT: no such file'))) });
    await expect(gone.files.open()).resolves.toEqual({ ok: false, error: 'ENOENT: no such file' });
  });
});
