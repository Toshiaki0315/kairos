import { describe, expect, it } from 'vitest';
import { clampPillar, formatPillar, gapSeen, newPillar, NEW_RUN, parsePillars, poseSeen, type Run } from './drivingWorld';

describe('pillars', () => {
  it('are read from the texts of the node, leaving out what is not a pillar', () => {
    expect(parsePillars(['1.5, 0.0, 0.25', '-1,-0.5,0.1', 'here', '1, 2'])).toEqual([
      { x: 1.5, y: 0, radius: 0.25 },
      { x: -1, y: -0.5, radius: 0.1 },
    ]);
    expect(parsePillars(undefined)).toEqual([]);
  });

  it('are written to the centimetre, as the node reads them', () => {
    expect(formatPillar({ x: 1.23456, y: -0.001, radius: 0.25 })).toBe('1.23, 0.00, 0.25');
  });

  it('stay in the room and within the sizes the node takes', () => {
    expect(clampPillar({ x: 9, y: -9, radius: 2 })).toEqual({ x: 3, y: -2, radius: 0.5 });
    expect(clampPillar({ x: 1, y: 1, radius: 0 })).toEqual({ x: 1, y: 1, radius: 0.05 });
  });

  it('are put where no other stands, and not on the start of the bases', () => {
    const pillars = [{ x: 1.5, y: 0, radius: 0.25 }];
    for (let i = 0; i < 7; i++) pillars.push(newPillar(pillars));

    for (const [i, a] of pillars.entries()) {
      expect(clampPillar(a)).toEqual(a);
      expect(Math.hypot(a.x, a.y)).toBeGreaterThan(a.radius + 0.18);
      for (const b of pillars.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(a.radius + b.radius);
    }
  });
});

describe('a run of a base', () => {
  const at = (x: number, y = 0) => ({ x, y, yaw: 0 });
  /** Gaps in metres, one every 0.1 s, from 1 s on. */
  const drive = (gaps: number[], run: Run = NEW_RUN) => gaps.reduce((r, gap, i) => gapSeen(r, gap, 1000 + i * 100), run);

  it('keeps the gap now and the smallest there was', () => {
    expect(drive([1.07, 0.5, 0.12, 0.3])).toMatchObject({ gap: 0.3, lowest: 0.12, hits: 0 });
  });

  it('counts each time it touches something once, however long it stays there', () => {
    expect(drive([0.2, 0, 0, 0, 0.1, 0, 0])).toMatchObject({ gap: 0, lowest: 0, hits: 2 });
  });

  it('keeps the way it went', () => {
    const run = [0, 0.05, 0.1].reduce((r, x, i) => poseSeen(r, at(x), 1000 + i * 100), NEW_RUN);

    expect(run.trail.map((p) => p.x)).toEqual([0, 0.05, 0.1]);
    expect(run.truth).toEqual(at(0.1));
  });

  it('starts anew when the base is put back at the start, from here or elsewhere', () => {
    let run = drive([0.2, 0], poseSeen(NEW_RUN, at(1.07), 900));
    run = poseSeen(run, at(0), 1300);

    expect(run).toMatchObject({ truth: at(0), trail: [at(0)], gap: null, lowest: null, hits: 0 });
  });

  it('does not take what was still on its way for a hit of the new run', () => {
    let run = drive([0.2, 0], poseSeen(NEW_RUN, at(1.07), 900));
    run = poseSeen(run, at(0), 1300);
    run = gapSeen(run, 0, 1350);
    expect(run).toMatchObject({ gap: null, lowest: null, hits: 0 });

    run = gapSeen(run, 1.07, 1700);
    expect(run).toMatchObject({ gap: 1.07, lowest: 1.07, hits: 0 });
  });

  it('does not count a contact from before that comes late, and counts the next one', () => {
    let run = drive([0.2, 0], poseSeen(NEW_RUN, at(1.07), 900));
    run = poseSeen(run, at(0), 1300);
    run = gapSeen(run, 0, 1700);
    expect(run).toMatchObject({ gap: 0, lowest: null, hits: 0 });

    run = gapSeen(run, 1.07, 1800);
    expect(run).toMatchObject({ gap: 1.07, lowest: 1.07, hits: 0 });
    run = gapSeen(run, 0, 3800);
    expect(run).toMatchObject({ gap: 0, lowest: 0, hits: 1 });
  });

  it('starts anew at the first place it is seen at when that is the start, whatever gaps came before', () => {
    const before = drive([0, 0]);
    expect(before).toMatchObject({ lowest: 0, hits: 1 });

    expect(poseSeen(before, at(0.01), 1200)).toMatchObject({ gap: null, lowest: null, hits: 0 });
    // Seen elsewhere first, it did run into what it touches.
    expect(poseSeen(before, at(1.07), 1200)).toMatchObject({ lowest: 0, hits: 1 });
  });

  it('goes on when messages were missed and the base moved far in between', () => {
    let run = drive([0.2, 0], poseSeen(NEW_RUN, at(0), 900));
    run = poseSeen(run, at(1.07), 1300);

    expect(run).toMatchObject({ lowest: 0, hits: 1 });
  });
});
