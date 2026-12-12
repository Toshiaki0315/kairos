import { useState } from 'react';
import type { TrialFileApi } from '../../electron/ipc';
import { errorMessage } from '../emulator/errors';
import { failureBound, summarize, timeOfDay, trialCsv, VERDICT_LABELS, type Trial, type TrialSettings } from './trial';
import type { Trials } from './useTrials';

export interface TrialSectionProps {
  trials: Trials;
  bases: readonly string[];
  connected: boolean;
  /** Saves the results; without it there is no button for that. */
  files?: TrialFileApi;
}

const FIELDS = [
  { key: 'count', label: '回数', min: 1, max: 100 },
  { key: 'gapCm', label: '残すすき間（cm）', min: 0, max: 100 },
  { key: 'timeLimit', label: '制限時間（秒）', min: 5, max: 120 },
] as const;
type Drafts = Record<(typeof FIELDS)[number]['key'], string>;

const inCm = (metres: number) => (metres * 100).toFixed(1);
const span = ({ lowest }: ReturnType<typeof summarize>) => (lowest === null ? '—' : `${inCm(lowest[0])}〜${inCm(lowest[1])} cm`);
const conditionsOf = (trial: Trial) =>
  trial.conditions
    .filter(([name]) => name !== '柱')
    .map(([name, value]) => `${name} ${value}`)
    .join('・');

/** What came of a trial, or how far it is. */
function Result({ trial }: { trial: Trial }) {
  const summary = summarize(trial);
  const { passed, total, failures } = summary;
  const kinds = (['hit', 'near', 'endless'] as const).filter((kind) => failures[kind] > 0).map((kind) => `${VERDICT_LABELS[kind]} ${failures[kind]} 回`);
  return (
    <div role="status" className="trial-result">
      {trial.state === 'running' && (
        <p>
          {total + 1} / {trial.settings.count} 回目
        </p>
      )}
      {trial.reason !== null && <p className="trial-reason">{trial.reason}</p>}
      {total > 0 && (
        <>
          <p className="trial-score">
            {total} 回中 {passed} 回合格
          </p>
          <p>
            {kinds.length > 0 && `${kinds.join('・')}。`}最小のすき間 {span(summary)}
          </p>
        </>
      )}
    </div>
  );
}

/**
 * Repeats the run in the driving world and counts how often the base stops without hitting
 * anything. Each run starts a little differently; see docs/TRIAL_SPEC.md for why.
 */
export function TrialSection({ trials: { trials, isRunning, start, stop }, bases, connected, files }: TrialSectionProps) {
  const [drafts, setDrafts] = useState<Drafts>({ count: '20', gapCm: '0', timeLimit: '20' });
  const [picked, setPicked] = useState<string | null>(null);
  const [saved, setSaved] = useState<{ text: string; failed: boolean } | null>(null);
  const [trial, ...before] = trials;
  const base = picked !== null && bases.includes(picked) ? picked : bases[0];
  const isValid = FIELDS.every(({ key, min, max }) => {
    const value = Number(drafts[key]);
    return drafts[key].trim() !== '' && value >= min && value <= max && (key !== 'count' || Number.isInteger(value));
  });
  const passedAll = trial?.state === 'done' && trial.runs.every((run) => run.verdict === 'pass');

  const begin = () => {
    setSaved(null);
    const settings: TrialSettings = {
      base,
      count: Number(drafts.count),
      minGap: Number(drafts.gapCm) / 100,
      timeLimit: Number(drafts.timeLimit),
    };
    void start(settings);
  };
  const save = async () => {
    if (!files) return;
    setSaved(null);
    try {
      const result = await files.save(trialCsv(trial));
      if (result.ok) setSaved({ text: `保存しました: ${result.path.split(/[\\/]/).pop()}`, failed: false });
      else if ('error' in result) setSaved({ text: `保存できません: ${result.error}`, failed: true });
    } catch (e) {
      setSaved({ text: `保存できません: ${errorMessage(e)}`, failed: true });
    }
  };

  return (
    <section className="trial" aria-label="繰り返し試験">
      <h3>繰り返し試験</h3>
      <p className="device-note">
        出発点とタイマーを少しずつずらしながら走行を繰り返し、ぶつからずに止まれた回数を数える。同じ走行を繰り返すだけでは、ぎりぎりの失敗は見つからない。
      </p>
      <div className="trial-settings">
        {bases.length > 1 && (
          <label>
            車体
            <select aria-label="車体" value={base} disabled={isRunning} onChange={(e) => setPicked(e.target.value)}>
              {bases.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </label>
        )}
        {FIELDS.map(({ key, label, min, max }) => (
          <label key={key}>
            {label}
            <input
              type="number"
              aria-label={label}
              min={min}
              max={max}
              value={drafts[key]}
              disabled={isRunning}
              onChange={(e) => setDrafts({ ...drafts, [key]: e.target.value })}
            />
          </label>
        ))}
        {isRunning ? (
          <button type="button" onClick={stop}>
            中止
          </button>
        ) : (
          <button type="button" disabled={!connected || base === undefined || !isValid} onClick={begin}>
            試験を始める
          </button>
        )}
      </div>
      {trial && (
        <>
          <Result trial={trial} />
          {passedAll && (
            <p className="trial-bound">
              すべて合格。ただし、この回数で言えるのは「失敗は多くても {Math.round(failureBound(trial.runs.length) * 100)}% ほど」まで（95%
              の確かさ）。シミュレーションの中での割合で、実機のものではない。
            </p>
          )}
          <p className="device-note">{conditionsOf(trial)}</p>
          {trial.runs.length > 0 && (
            <div className="trial-runs">
              <table className="world-results" aria-label="回ごとの結果">
                <thead>
                  <tr>
                    <th scope="col">回</th>
                    <th scope="col">結果</th>
                    <th scope="col">最小のすき間</th>
                    <th scope="col">時間</th>
                  </tr>
                </thead>
                <tbody>
                  {trial.runs.map((run, i) => (
                    <tr key={i} className={run.verdict === 'pass' ? undefined : 'failed'}>
                      <th scope="row">{i + 1}</th>
                      <td>{VERDICT_LABELS[run.verdict]}</td>
                      <td>{inCm(run.lowest)} cm</td>
                      <td>{run.seconds === null ? '—' : `${run.seconds.toFixed(1)} 秒`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {files && trial.state !== 'running' && trial.runs.length > 0 && (
            <button type="button" onClick={() => void save()}>
              CSV で保存
            </button>
          )}
          {saved && (
            <p role={saved.failed ? 'alert' : undefined} className={saved.failed ? 'error-message' : 'device-note'}>
              {saved.text}
            </p>
          )}
        </>
      )}
      {before.length > 0 && (
        <table className="world-results trial-before" aria-label="これまでの試験">
          <thead>
            <tr>
              <th scope="col">これまでの試験</th>
              <th scope="col">合格</th>
              <th scope="col">最小のすき間</th>
            </tr>
          </thead>
          <tbody>
            {before.map((old) => {
              const summary = summarize(old);
              return (
                <tr key={old.id}>
                  <th scope="row">
                    {timeOfDay(old.startedAt)}
                    <span className="trial-conditions">{conditionsOf(old)}</span>
                  </th>
                  <td>
                    {summary.passed} / {summary.total}
                  </td>
                  <td>{span(summary)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}
