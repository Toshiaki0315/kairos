import { describe, expect, it } from 'vitest';
import { addPacket, prunePackets } from './packets';

describe('packets', () => {
  it('appends a packet', () => {
    expect(addPacket([], { id: 1, createdAt: 0 }, { ttlMs: 800, max: 8 })).toEqual([{ id: 1, createdAt: 0 }]);
  });

  it('removes packets that finished travelling along the edge', () => {
    const list = [
      { id: 1, createdAt: 0 },
      { id: 2, createdAt: 500 },
    ];
    expect(addPacket(list, { id: 3, createdAt: 900 }, { ttlMs: 800, max: 8 }).map((p) => p.id)).toEqual([2, 3]);
  });

  it('keeps at most `max` packets, dropping the oldest', () => {
    let list: { id: number; createdAt: number }[] = [];
    for (let i = 0; i < 5; i++) list = addPacket(list, { id: i, createdAt: i }, { ttlMs: 1000, max: 3 });
    expect(list.map((p) => p.id)).toEqual([2, 3, 4]);
  });

  it('prunes expired packets and returns the same array when nothing changed', () => {
    const list = [{ id: 1, createdAt: 0 }];
    expect(prunePackets(list, 100, 800)).toBe(list);
    expect(prunePackets(list, 800, 800)).toEqual([]);
  });
});
