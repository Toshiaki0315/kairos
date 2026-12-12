import { describe, expect, it } from 'vitest';
import { passRange, sweepCsv, sweepValues, type Sweep } from './sweep';
import type { Trial, Verdict } from './trial';

const trial = (verdicts: Verdict[], lowest = 0.05): Trial => ({
  id: 1,
  startedAt: new Date(2026, 11, 12, 9, 5, 7),
  settings: { base: 'rover', count: 3, minGap: 0, timeLimit: 20, goal: 'stop' },
  conditions: [['停止距離', '20 cm'], ['加速の限界', '0.5 m/s²']],
  facts: null,
  runs: verdicts.map((verdict) => ({ verdict, lowest: verdict === 'hit' ? 0 : lowest, seconds: verdict === 'endless' ? null : 3.25, distance: 1 })),
  state: 'done',
  reason: null,
});

describe('sweepValues', () => {
  it('goes from the first value to the last one, without the errors of adding tenths', () => {
    expect(sweepValues('threshold', 20, 60, 10)).toEqual([20, 30, 40, 50, 60]);
    expect(sweepValues('sensor_timeout', 0.1, 0.7, 0.2)).toEqual([0.1, 0.3, 0.5, 0.7]);
    // The last step would go past the end.
    expect(sweepValues('threshold', 20, 45, 10)).toEqual([20, 30, 40]);
  });

  it.each([
    ['the wrong way round', 60, 20, 10],
    ['one value only', 20, 20, 10],
    ['no step', 20, 60, 0],
    ['more than 20 values', 0, 100, 1],
    ['past what the controller is for', 50, 110, 10],
    ['finer than the slider', 20, 22, 0.5],
    ['not a number', Number.NaN, 60, 10],
  ])('has none for %s', (_, from, to, step) => {
    expect(sweepValues('threshold', from, to, step)).toBeNull();
  });

  it('has none for a timeout of 0, which the controller refuses', () => {
    expect(sweepValues('sensor_timeout', 0, 1, 0.5)).toBeNull();
  });
});

describe('passRange', () => {
  it('is what can be said with 95% confidence, and narrower with more runs', () => {
    const percent = (passed: number, total: number) => passRange(passed, total).map((share) => Math.round(share * 100));
    expect(percent(20, 20)).toEqual([84, 100]);
    expect(percent(0, 20)).toEqual([0, 16]);
    expect(percent(126, 150)).toEqual([77, 89]);
    expect(percent(3, 3)).toEqual([44, 100]);
  });
});

describe('sweepCsv', () => {
  it('has what was set, a line per value, and a line per run', () => {
    const sweep: Sweep = {
      startedAt: new Date(2026, 11, 12, 9, 5, 7),
      settings: { base: 'rover', count: 3, minGap: 0.02, timeLimit: 20, goal: 'stop' },
      parameter: 'threshold',
      values: [20, 60, 80],
      steps: [
        { value: 20, trial: trial(['hit', 'cut', 'endless']) },
        { value: 60, trial: trial(['pass', 'pass', 'near'], 0.07) },
      ],
      state: 'stopped',
      reason: '中止しました',
    };
    const csv = sweepCsv(sweep);
    const lines = csv.slice(1).split('\r\n');

    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(lines).toContain('開始,2026-12-12 09:05:07');
    expect(lines).toContain('変えたもの,停止距離 (cm)');
    expect(lines).toContain('残すすき間 (cm),2');
    expect(lines).toContain('加速の限界,0.5 m/s²');
    expect(lines).toContain('中止の理由,中止しました');
    // The swept value is in the lines below, not among what stayed the same.
    expect(lines).not.toContain('停止距離,20 cm');
    expect(lines).toContain('停止距離 (cm),回数,合格,衝突,すき間不足,止まらない,止まった,指令が途切れた,最小のすき間 (cm)');
    expect(lines).toContain('20,3,0,1,0,1,0,1,0.0');
    expect(lines).toContain('60,3,2,0,1,0,0,0,7.0');
    expect(lines).toContain('停止距離 (cm),回,結果,最小のすき間 (cm),止まるまで (秒),走った距離 (m),備考');
    expect(lines).toContain('20,3,止まらない,5.0,,1.00,');
    expect(lines).toContain('60,1,合格,7.0,3.3,1.00,');
  });
});
