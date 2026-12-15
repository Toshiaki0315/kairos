/** The part of node:fs/promises' stat this module uses, so tests can play it. */
export type StatFile = (file: string) => Promise<{ size: number; isFile(): boolean }>;

/**
 * The size of `file` in bytes; rejects when it is not a regular file. A pipe or a device says it
 * is empty, so it would pass any size limit, and reading it never ends or fills the memory.
 */
export async function regularFileSize(file: string, stat: StatFile): Promise<number> {
  const found = await stat(file);
  if (!found.isFile()) throw new Error('ふつうのファイルではありません');
  return found.size;
}
