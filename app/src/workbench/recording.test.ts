import { describe, expect, it } from 'vitest';
import { noteText, parseNote, recordedAt, recordedBases, sizeText } from './recording';

describe('the note of a recording', () => {
  const note = { conditions: [['停止距離', '60 cm'] as [string, string]], pillars: [{ x: 1.5, y: 0, radius: 0.25 }] };

  it('comes back as it was written', () => {
    expect(parseNote(noteText(note))).toEqual(note);
  });

  it('is empty when it was written by something else', () => {
    const empty = { conditions: [], pillars: [] };
    for (const text of ['', 'hello', 'null', '[]', '{"conditions":3,"pillars":"x"}', '{"conditions":[["a"],[1,2]],"pillars":[{"x":"1"}]}']) {
      expect(parseNote(text)).toEqual(empty);
    }
  });
});

describe('a recording', () => {
  it('tells which bases were in it', () => {
    expect(
      recordedBases(['/diff_drives/rover/ground_truth', '/diff_drives/rover/odom', '/diff_drives/a/ground_truth', '/my/ground_truth']),
    ).toEqual(['a', 'rover']);
  });

  it('is named after when it was started', () => {
    expect(recordedAt('run-20261213-090503')).toBe('12/13 09:05:03');
  });

  it('tells its size', () => {
    expect(sizeText(34_000)).toBe('34 kB');
    expect(sizeText(2_340_000)).toBe('2.3 MB');
  });
});
