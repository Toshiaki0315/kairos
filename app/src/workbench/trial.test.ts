import { describe, expect, it } from 'vitest';
import { failureBound, RunJudge, summarize, trialCsv, type Trial, type TrialRun, type TrialSettings } from './trial';

const SETTINGS: TrialSettings = { base: 'rover', count: 3, minGap: 0.05, timeLimit: 20, goal: 'stop' };
const at = (x: number, y = 0, yaw = 0) => ({ x, y, yaw });

/** Plays a run at 10 messages a second: the gap is 1.07 m less the way driven. Commands come until `silentFrom` (ms). */
function play(judge: RunJudge, positions: number[], silentFrom = Infinity) {
  const gapAt = (x: number) => Math.max(0, 1.07 - x);
  for (const [i, x] of positions.entries()) {
    const now = (i + 1) * 100;
    if (now < silentFrom) judge.command(now);
    const result = judge.gap(gapAt(x), now) ?? judge.pose(at(x), now) ?? judge.tick(now);
    if (result) return { ...result, at: now };
  }
  return null;
}
const ramp = (to: number) => Array.from({ length: Math.round(to / 0.05) + 1 }, (_, i) => i * 0.05);
const still = (x: number, seconds: number) => Array<number>(seconds * 10).fill(x);

describe('RunJudge', () => {
  it('passes a run that stood for 2 s with enough of a gap, and says when it had stopped', () => {
    const result = play(new RunJudge(SETTINGS, 0), [...still(0, 0.5), ...ramp(0.9), ...still(0.9, 3)]);

    expect(result).toMatchObject({ run: { verdict: 'pass', seconds: 2.4 } });
    expect(result!.run!.lowest).toBeCloseTo(0.17);
    // 2 s after it last moved.
    expect(result!.at).toBe(4400);
  });

  it('fails a run that stopped nearer than it may', () => {
    const result = play(new RunJudge(SETTINGS, 0), [...ramp(1.05), ...still(1.05, 3)]);

    expect(result!.run).toMatchObject({ verdict: 'near' });
    expect(result!.run!.lowest).toBeCloseTo(0.02);
  });

  it('fails a run at once when the base touches something', () => {
    const result = play(new RunJudge({ ...SETTINGS, minGap: 0 }, 0), [...ramp(1.1), ...still(1.1, 3)]);

    expect(result!.run).toEqual({ verdict: 'hit', lowest: 0, seconds: 2.3, distance: expect.closeTo(0.95) });
  });

  it('takes a gap of 0 for a hit even when no gap at all is asked for, and just above it for a pass', () => {
    const result = play(new RunJudge({ ...SETTINGS, minGap: 0 }, 0), [...ramp(1.05), ...still(1.05, 3)]);

    expect(result!.run!.verdict).toBe('pass');
  });

  it('fails a run that is still going when the time is up', () => {
    const turning = new RunJudge({ ...SETTINGS, timeLimit: 10 }, 0);
    let result = null;
    for (let now = 100; now <= 10_000 && !result; now += 100) {
      // Out and back to turning on the spot, which is no standing still.
      result = turning.gap(0.4, now) ?? turning.pose(at(Math.min(0.5, now / 2000), 0, now / 1000), now) ?? turning.tick(now);
    }

    expect(result!.run).toEqual({ verdict: 'endless', lowest: 0.4, seconds: null, distance: expect.closeTo(0.35) });
  });

  it('does not count a pause shorter than 2 s as the end', () => {
    const judge = new RunJudge({ ...SETTINGS, minGap: 0 }, 0);

    // With noise a base that stood can creep on, into the pillar.
    const result = play(judge, [...ramp(0.9), ...still(0.9, 1.5), 0.95, ...still(0.95, 1.5), 1.0, 1.07]);

    expect(result!.run!.verdict).toBe('hit');
  });

  it('waits longer when the sensors can be silent for a while, as the base goes on after that', () => {
    const judge = new RunJudge({ ...SETTINGS, minGap: 0 }, 0, 1.5);

    // Held back for 3 s in the middle of the room, which is no end yet.
    const result = play(judge, [...ramp(0.5), ...still(0.5, 3), ...ramp(0.4).map((x) => 0.5 + x), ...still(0.9, 4)]);

    expect(result!.run!.verdict).toBe('pass');
    expect(result!.run!.lowest).toBeCloseTo(0.17);
    // It may also take that much longer to set off.
    const waiting = new RunJudge(SETTINGS, 0, 1.5);
    expect(waiting.tick(6400)).toBeNull();
    expect(waiting.tick(6500)!.problem).toMatch(/センサーの値が届いているか/);
  });

  it('fails a run in which the base stood because no command came any more, however large the gap', () => {
    // The base's own watchdog stopped it, as when the node that drives it is gone.
    const result = play(new RunJudge(SETTINGS, 0), [...ramp(0.5), ...still(0.5, 3)], 1000);

    expect(result!.run).toMatchObject({ verdict: 'cut', seconds: 1.1 });
    expect(result!.run!.lowest).toBeCloseTo(0.57);
  });

  it('lets commands stay away as long as the sensors may, as a node may answer each reading with one', () => {
    const drive = [...ramp(0.9), ...still(0.9, 5)];

    // It stopped at 1.9 s and is judged at 5.4 s; the last command came at 3.4 s or 2.4 s.
    expect(play(new RunJudge(SETTINGS, 0, 1.5), drive, 3500)!.run!.verdict).toBe('pass');
    expect(play(new RunJudge(SETTINGS, 0, 1.5), drive, 2500)!.run!.verdict).toBe('cut');
  });

  describe('when the base is to keep going', () => {
    const GO: TrialSettings = { ...SETTINGS, timeLimit: 10, goal: 'go' };
    /** Round in a circle of 0.5 m, 0.05 m each time. */
    const circle = (judge: RunJudge, gap: number, silentFrom = Infinity) => {
      for (let now = 100; ; now += 100) {
        if (now < silentFrom) judge.command(now);
        const angle = now / 1000;
        const result = judge.gap(gap, now) ?? judge.pose(at(0.5 * Math.cos(angle), 0.5 * Math.sin(angle), angle), now) ?? judge.tick(now);
        if (result) return { ...result, at: now };
      }
    };

    it('passes a run that is still going when the time is up, and says how far it went', () => {
      const result = circle(new RunJudge(GO, 0), 0.4);

      expect(result).toMatchObject({ at: 10_000, run: { verdict: 'pass', seconds: null } });
      // From 0.3 s on; what came before can be from the run before.
      expect(result.run!.distance).toBeCloseTo(4.8, 0);
    });

    it('fails one that came too near on the way, or touched something', () => {
      expect(circle(new RunJudge(GO, 0), 0.03).run!.verdict).toBe('near');
      expect(circle(new RunJudge(GO, 0), 0)).toMatchObject({ at: 300, run: { verdict: 'hit' } });
    });

    it('fails one that stood for 2 s, whether told to or because no command came', () => {
      const drive = [...ramp(0.5), ...still(0.5, 3)];

      expect(play(new RunJudge(GO, 0), drive)!.run).toMatchObject({ verdict: 'halted', seconds: 1.1 });
      expect(play(new RunJudge(GO, 0), drive, 1000)!.run).toMatchObject({ verdict: 'cut' });
    });

    it('does not pass one whose commands stopped just before the time was up', () => {
      expect(circle(new RunJudge(GO, 0), 0.4, 8900).run!.verdict).toBe('cut');
      expect(circle(new RunJudge(GO, 0), 0.4, 9200).run!.verdict).toBe('pass');
    });
  });

  describe('when the node that drives the base is started with the run', () => {
    const started = (settings = SETTINGS) => new RunJudge(settings, 0, 0, true);

    it('counts the time from the first command, as the start of the node says nothing about it', () => {
      const judge = started({ ...SETTINGS, timeLimit: 5 });
      for (let now = 100; now <= 3000; now += 100) {
        expect(judge.gap(1.07, now) ?? judge.pose(at(0), now) ?? judge.tick(now)).toBeNull();
      }
      judge.command(3000);
      let result = null;
      let now = 3000;
      for (const x of [...ramp(0.9), ...still(0.9, 3)]) {
        now += 100;
        judge.command(now);
        result ??= judge.gap(1.07 - x, now) ?? judge.pose(at(x), now) ?? judge.tick(now);
      }

      expect(result!.run).toMatchObject({ verdict: 'pass', seconds: 1.9 });
    });

    it('does not take the last commands of the run before for the first one', () => {
      const judge = started();
      judge.command(200);
      expect(judge.tick(14_900)).toBeNull();
    });

    it('waits 15 s for the first command, and then ends the trial', () => {
      const judge = started();

      expect(judge.tick(14_900)).toBeNull();
      expect(judge.tick(15_000)!.problem).toMatch(/rover への指令が.*15 秒.*届きません/);
    });

    it('fails a run that touches something even before the first command', () => {
      expect(started().gap(0, 400)).toMatchObject({ run: { verdict: 'hit', seconds: 0 } });
    });

    it('gives the base 5 s from the first command to set off', () => {
      const judge = started();
      judge.command(4000);

      expect(judge.tick(8900)).toBeNull();
      expect(judge.hasSetOff).toBe(false);
      expect(judge.tick(9000)!.problem).toMatch(/動き出しません/);
    });
  });

  it('ends the whole trial when the base does not set off, as the next runs would not either', () => {
    const result = play(new RunJudge(SETTINGS, 0), still(0.01, 8));

    expect(result).toMatchObject({ at: 5000 });
    expect(result!.problem).toMatch(/動き出しません/);
  });

  it('ends the whole trial when nothing is heard from the base, or of its gap', () => {
    const silent = new RunJudge(SETTINGS, 0);
    expect(silent.tick(4900)).toBeNull();
    expect(silent.tick(5000)!.problem).toMatch(/動き出しません/);

    const blind = new RunJudge(SETTINGS, 0);
    const positions = [...ramp(0.9), ...still(0.9, 3)];
    const ends = positions.map((x, i) => blind.pose(at(x), (i + 1) * 100)).find((end) => end !== null);
    expect(ends!.problem).toMatch(/すき間が届きません/);
  });

  it('leaves out what can still be from before the run', () => {
    const judge = new RunJudge(SETTINGS, 1000);

    expect(judge.gap(0, 1200)).toBeNull();
    expect(judge.pose(at(1.07), 1200)).toBeNull();
    expect(judge.pose(at(0), 1400)).toBeNull();
    // Had the first pose counted, the base would have moved a metre.
    expect(judge.tick(6000)!.problem).toMatch(/動き出しません/);
  });
});

const run = (verdict: TrialRun['verdict'], lowest: number, seconds: number | null = 3): TrialRun => ({ verdict, lowest, seconds, distance: 1.234 });
const trial = (runs: TrialRun[], more: Partial<Trial> = {}): Trial => ({
  id: 1,
  startedAt: new Date(2026, 11, 12, 9, 5, 7),
  settings: { ...SETTINGS, count: runs.length },
  conditions: [['停止距離', '42 cm'], ['加速の限界', '0.5 m/s²']],
  facts: null,
  runs,
  state: 'done',
  reason: null,
  ...more,
});

describe('summarize', () => {
  it('counts the passes, the kinds of failure, and the span of the smallest gaps', () => {
    const runs = [run('pass', 0.07), run('hit', 0), run('hit', 0), run('near', 0.02), run('endless', 0.4, null), run('cut', 0.3)];

    expect(summarize(trial(runs))).toEqual({ passed: 1, total: 6, failures: { hit: 2, near: 1, endless: 1, cut: 1, halted: 0 }, lowest: [0, 0.4], distance: [1.234, 1.234] });
  });

  it('has no span before the first run ended', () => {
    expect(summarize(trial([]))).toEqual({ passed: 0, total: 0, failures: { hit: 0, near: 0, endless: 0, cut: 0, halted: 0 }, lowest: null, distance: null });
  });
});

describe('failureBound', () => {
  it('is how often runs may still fail, with 95 % confidence, when all of them passed', () => {
    expect([10, 20, 50, 100].map((count) => Math.round(failureBound(count) * 100))).toEqual([26, 14, 6, 3]);
  });
});

describe('trialCsv', () => {
  it('has the conditions first and then a line per run, as a spreadsheet reads it', () => {
    const csv = trialCsv(trial([run('pass', 0.0712, 2.42), run('endless', 0.4, null)], { state: 'stopped', reason: 'つながりが切れた, "多分"' }));

    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv.slice(1).split('\r\n')).toEqual([
      '開始,2026-12-12 09:05:07',
      '車体,rover',
      '残すすき間 (cm),5',
      '制限時間 (秒),20',
      '合格の条件,止まる',
      '停止距離,42 cm',
      '加速の限界,0.5 m/s²',
      '結果,2 回中 1 回合格',
      '中止の理由,"つながりが切れた, ""多分"""',
      '',
      '回,結果,最小のすき間 (cm),止まるまで (秒),走った距離 (m),備考',
      '1,合格,7.1,2.4,1.23,',
      '2,止まらない,40.0,,1.23,',
      '',
    ]);
  });

  it('says what the base was to do, and how the node of a run ended', () => {
    const csv = trialCsv(trial([{ ...run('cut', 0.3), note: '終了コード 1' }], { settings: { ...SETTINGS, goal: 'go' } }));

    expect(csv).toContain('合格の条件,走り続ける\r\n');
    expect(csv).toContain('1,指令が途切れた,30.0,3.0,1.23,終了コード 1\r\n');
  });
});

describe('trialCsv and what a node printed', () => {
  it('keeps a spreadsheet from reading it as a formula, and leaves numbers below 0 as they are', () => {
    const csv = trialCsv(trial([{ ...run('hit', -0.03), note: '=HYPERLINK("http://example.invalid")' }]));

    expect(csv).toContain(`1,衝突,-3.0,3.0,1.23,"'=HYPERLINK(""http://example.invalid"")"\r\n`);
  });
});
