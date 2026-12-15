import { describe, expect, it, vi } from 'vitest';
import { regularFileSize } from './fileSize';

describe('regularFileSize', () => {
  it('gives the size of a regular file', async () => {
    const stat = vi.fn(async () => ({ size: 120, isFile: () => true }));

    await expect(regularFileSize('/docs/lab.json', stat)).resolves.toBe(120);
    expect(stat).toHaveBeenCalledWith('/docs/lab.json');
  });

  it('refuses what is not a regular file: a pipe or a device says it is empty and never ends', async () => {
    const stat = vi.fn(async () => ({ size: 0, isFile: () => false }));

    await expect(regularFileSize('/dev/zero', stat)).rejects.toThrow('ふつうのファイルではありません');
  });

  it('passes on why the file could not be looked at', async () => {
    const stat = vi.fn(async () => Promise.reject(new Error('ENOENT: no such file')));

    await expect(regularFileSize('/docs/gone.json', stat)).rejects.toThrow('ENOENT: no such file');
  });
});
