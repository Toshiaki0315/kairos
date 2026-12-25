import { useState } from 'react';
import type { TrialFileApi } from '../../electron/ipc';
import { errorMessage } from '../emulator/errors';
import { canRunCode, lengthProblem } from './nodeScripts';
import { SweepResult } from './SweepResult';
import { SWEEPS, sweepCsv, sweepValues, type SweepParameter } from './sweep';
import {
  conditionsText,
  failureBound,
  failuresText,
  GOAL_LABELS,
  inCm,
  summarize,
  timeOfDay,
  trialCsv,
  VERDICT_LABELS,
  type Goal,
  type Trial,
  type TrialSettings,
} from './trial';
import type { NodeScripts } from './useNodeScripts';
import type { Trials } from './useTrials';

export interface TrialSectionProps {
  trials: Trials;
  bases: readonly string[];
  connected: boolean;
  /** The nodes of the learner's own; one of them can drive the base instead of what runs already. */
  ownNodes?: NodeScripts;
  /** Saves the results; without it there is no button for that. */
  files?: TrialFileApi;
}

const FIELDS = [
  { key: 'count', label: '回数', min: 1, max: 100 },
  { key: 'gapCm', label: '残すすき間（cm）', min: 0, max: 100 },
  { key: 'timeLimit', label: '制限時間（秒）', min: 5, max: 120 },
] as const;
type Drafts = Record<(typeof FIELDS)[number]['key'], string>;

/** How the values to try are given, as typed. */
interface SweepDraft {
  from: string;
  to: string;
  step: string;
}
const SWEEP_FIELDS = [
  ['from', 'から'],
  ['to', 'まで'],
  ['step', 'きざみ'],
] as const;
const SWEEP_DRAFTS: Record<SweepParameter, SweepDraft> = {
  threshold: { from: '20', to: '70', step: '10' },
  sensor_timeout: { from: '0.2', to: '1', step: '0.2' },
};
/** About how long (s) a run takes, with the wait until the base has surely stopped. */
const RUN_S = 6;

/** A field that was cleared is no number, rather than 0. */
const numberOf = (text: string) => (text.trim() === '' ? Number.NaN : Number(text));
const span = ({ lowest }: ReturnType<typeof summarize>) => (lowest === null ? '—' : `${inCm(lowest[0])}〜${inCm(lowest[1])} cm`);

/** What came of a trial, or how far it is. */
function Result({ trial }: { trial: Trial }) {
  const summary = summarize(trial);
  const { passed, total, distance } = summary;
  const failures = failuresText(summary);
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
            {failures && `${failures}。`}最小のすき間 {span(summary)}
            {trial.settings.goal === 'go' && distance !== null && `。走った距離 ${distance[0].toFixed(1)}〜${distance[1].toFixed(1)} m`}
          </p>
        </>
      )}
    </div>
  );
}

/**
 * Repeats the run in the driving world and counts how often the base stops, or keeps going,
 * without hitting anything. Each run starts a little differently; see docs/TRIAL_SPEC.md for why.
 */
export function TrialSection({ trials: { trials, sweep, isRunning, start, startSweep, stop }, bases, connected, ownNodes, files }: TrialSectionProps) {
  const [drafts, setDrafts] = useState<Drafts>({ count: '20', gapCm: '0', timeLimit: '20' });
  const [goal, setGoal] = useState<Goal>('stop');
  const [nodeId, setNodeId] = useState<string | null>(null);
  const [varied, setVaried] = useState<SweepParameter | null>(null);
  const [sweepDrafts, setSweepDrafts] = useState(SWEEP_DRAFTS);
  const [picked, setPicked] = useState<string | null>(null);
  const [saved, setSaved] = useState<{ text: string; failed: boolean } | null>(null);
  const [trial, ...before] = trials;
  const scripts = ownNodes?.isAvailable ? ownNodes.scripts : [];
  const node = scripts.find(({ id }) => id === nodeId) ?? null;
  // What can be varied belongs to the safety controller, which a node of one's own replaces.
  const parameter = node === null ? varied : null;
  const base = picked !== null && bases.includes(picked) ? picked : bases[0];
  const isValid = (node === null || canRunCode(node.code)) && FIELDS.every(({ key, min, max }) => {
    const value = Number(drafts[key]);
    return drafts[key].trim() !== '' && value >= min && value <= max && (key !== 'count' || Number.isInteger(value));
  });
  const tooLong = node === null ? null : lengthProblem(node.code);
  const draft = parameter === null ? null : sweepDrafts[parameter];
  const values = parameter === null || draft === null ? null : sweepValues(parameter, numberOf(draft.from), numberOf(draft.to), numberOf(draft.step));
  const runs = (values?.length ?? 0) * Number(drafts.count);
  const shownSweep = parameter !== null && sweep?.parameter === parameter ? sweep : null;
  const passedAll = trial?.state === 'done' && trial.runs.every((run) => run.verdict === 'pass');

  const begin = () => {
    setSaved(null);
    const settings: TrialSettings = {
      base,
      count: Number(drafts.count),
      minGap: Number(drafts.gapCm) / 100,
      timeLimit: Number(drafts.timeLimit),
      goal,
    };
    if (node !== null) {
      const claimed = ownNodes?.claim(node.id);
      if (claimed) void start(settings, claimed);
    } else if (parameter === null) void start(settings);
    else if (values !== null) void startSweep(settings, parameter, values);
  };
  const save = async (csv: string) => {
    if (!files) return;
    setSaved(null);
    try {
      const result = await files.save(csv);
      if (result.ok) setSaved({ text: `保存しました: ${result.path.split(/[\\/]/).pop()}`, failed: false });
      else if ('error' in result) setSaved({ text: `保存できません: ${result.error}`, failed: true });
    } catch (e) {
      setSaved({ text: `保存できません: ${errorMessage(e)}`, failed: true });
    }
  };

  const saving = (csv: () => string) => (
    <>
      {files && (
        <button type="button" onClick={() => void save(csv())}>
          CSV で保存
        </button>
      )}
      {saved && (
        <p role={saved.failed ? 'alert' : undefined} className={saved.failed ? 'error-message' : 'device-note'}>
          {saved.text}
        </p>
      )}
    </>
  );

  return (
    <section className="trial" aria-label="繰り返し試験">
      <h3>繰り返し試験</h3>
      <p className="device-note">
        出発点とタイマーを少しずつずらしながら走行を繰り返し、ぶつからずに止まれた回数を数える。止まらずによけて走る制御なら、合格の条件を「走り続ける」にする。同じ走行を繰り返すだけでは、ぎりぎりの失敗は見つからない。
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
        {scripts.length > 0 && (
          <label>
            動かすもの
            <select aria-label="動かすもの" value={node?.id ?? ''} disabled={isRunning} onChange={(e) => setNodeId(e.target.value === '' ? null : e.target.value)}>
              <option value="">いま動いている制御</option>
              {scripts.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          合格の条件
          <select aria-label="合格の条件" value={goal} disabled={isRunning} onChange={(e) => setGoal(e.target.value as Goal)}>
            {Object.entries(GOAL_LABELS).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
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
        {node === null && (
          <label>
            変えるもの
            <select
              aria-label="変えるもの"
              value={parameter ?? ''}
              disabled={isRunning}
              onChange={(e) => {
                setSaved(null);
                setVaried(e.target.value === '' ? null : (e.target.value as SweepParameter));
              }}
            >
              <option value="">なし（いまの設定で試す）</option>
              {Object.entries(SWEEPS).map(([key, { label }]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        )}
        {parameter !== null &&
          draft !== null &&
          SWEEP_FIELDS.map(([key, name]) => {
            const { unit, min, max, step } = SWEEPS[parameter];
            const label = `${name}（${unit}）`;
            return (
              <label key={key}>
                {label}
                <input
                  type="number"
                  aria-label={label}
                  min={key === 'step' ? step : min}
                  max={max}
                  step={step}
                  value={draft[key]}
                  disabled={isRunning}
                  onChange={(e) => setSweepDrafts({ ...sweepDrafts, [parameter]: { ...draft, [key]: e.target.value } })}
                />
              </label>
            );
          })}
        {isRunning ? (
          <button type="button" onClick={stop}>
            中止
          </button>
        ) : (
          <button type="button" disabled={!connected || base === undefined || !isValid || (parameter !== null && values === null)} onClick={begin}>
            試験を始める
          </button>
        )}
      </div>
      {node !== null && !isRunning && (
        <p className="device-note">「ノード作成」の {node.name} を、1 回ごとに起動し直して走らせる。ほかに車体へ指令を送るノードがあるときは始められない。</p>
      )}
      {tooLong && !isRunning && <p className="device-note trial-reason">{node?.name}: {tooLong}</p>}
      {parameter !== null && !isRunning && (
        <p className="device-note">
          {values === null
            ? `${SWEEPS[parameter].label}は ${SWEEPS[parameter].min}〜${SWEEPS[parameter].max} ${SWEEPS[parameter].unit}の間で、小さいほうから 2〜20 通りになるように決めてください。`
            : isValid &&
              `${values.length} 通り × ${drafts.count} 回 = ${runs} 回。およそ ${Math.max(1, Math.round((runs * RUN_S) / 60))} 分かかる。終わったら、いまの${SWEEPS[parameter].label}に戻す。`}
        </p>
      )}
      {shownSweep && (
        <>
          <SweepResult sweep={shownSweep} />
          {shownSweep.state !== 'running' && shownSweep.steps.length > 0 && saving(() => sweepCsv(shownSweep))}
        </>
      )}
      {parameter === null && trial && (
        <>
          <Result trial={trial} />
          {passedAll && (
            <p className="trial-bound">
              すべて合格。ただし、この回数で言えるのは「失敗は多くても {Math.round(failureBound(trial.runs.length) * 100)}% ほど」まで（95%
              の確かさ）。シミュレーションの中での割合で、実機のものではない。
            </p>
          )}
          <p className="device-note">{conditionsText(trial.conditions)}</p>
          {trial.runs.length > 0 && (
            <div className="trial-runs">
              <table className="world-results" aria-label="回ごとの結果">
                <thead>
                  <tr>
                    <th scope="col">回</th>
                    <th scope="col">結果</th>
                    <th scope="col">最小のすき間</th>
                    <th scope="col">時間</th>
                    <th scope="col">走った距離</th>
                  </tr>
                </thead>
                <tbody>
                  {trial.runs.map((run, i) => (
                    <tr key={i} className={run.verdict === 'pass' ? undefined : 'failed'}>
                      <th scope="row">{i + 1}</th>
                      <td>
                        {VERDICT_LABELS[run.verdict]}
                        {run.note && <span className="trial-conditions">{run.note}</span>}
                      </td>
                      <td>{inCm(run.lowest)} cm</td>
                      <td>{run.seconds === null ? '—' : `${run.seconds.toFixed(1)} 秒`}</td>
                      <td>{run.distance.toFixed(1)} m</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {trial.state !== 'running' && trial.runs.length > 0 && saving(() => trialCsv(trial))}
        </>
      )}
      {parameter === null && before.length > 0 && (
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
                    <span className="trial-conditions">
                      {old.settings.goal === 'go' && `${GOAL_LABELS.go}・`}
                      {conditionsText(old.conditions)}
                    </span>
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
