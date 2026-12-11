import { describe, expect, it } from 'vitest';
import { droppedFilePath } from './drop';

const file = (name: string) => ({ name }) as File;

describe('droppedFilePath', () => {
  const pathOf = (f: File) => ({ 'lab.json': '/docs/lab.json', 'b.json': '/docs/b.json' })[f.name] ?? '';

  it('takes the path of the first file dropped from the disk', () => {
    expect(droppedFilePath([file('lab.json'), file('b.json')], pathOf)).toBe('/docs/lab.json');
  });

  it('skips files that are not on the disk, which the page itself can make', () => {
    expect(droppedFilePath([file('made-in-page.json'), file('b.json')], pathOf)).toBe('/docs/b.json');
    expect(droppedFilePath([file('made-in-page.json')], pathOf)).toBeNull();
  });

  it('has nothing to open when no file was dropped', () => {
    expect(droppedFilePath([], pathOf)).toBeNull();
    expect(droppedFilePath(undefined, pathOf)).toBeNull();
  });
});
