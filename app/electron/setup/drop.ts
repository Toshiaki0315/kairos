/**
 * The path of the first file dropped from the disk, or null. `pathOf` (Electron's
 * webUtils.getPathForFile) gives '' for a file the page made itself, so only a real drop names
 * a file for the main process to read.
 */
export function droppedFilePath(
  files: ArrayLike<File> | null | undefined,
  pathOf: (file: File) => string,
): string | null {
  for (const file of Array.from(files ?? [])) {
    const path = pathOf(file);
    if (path !== '') return path;
  }
  return null;
}
