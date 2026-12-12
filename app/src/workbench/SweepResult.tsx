import { useState } from 'react';
import { commonConditions, passRange, SWEEPS, type Sweep } from './sweep';
import { conditionsText, failuresText, inCm, summarize } from './trial';

const percent = (share: number) => Math.round(share * 100);
const rangeText = (passed: number, total: number) => {
  const [low, high] = passRange(passed, total);
  return `${percent(low)}〜${percent(high)}%`;
};

/** The values with at least one run, and how those went. */
function tried({ steps }: Sweep) {
  return steps.map(({ value, trial }) => ({ value, summary: summarize(trial) })).filter(({ summary }) => summary.total > 0);
}

/** The share of the runs that passed for each value, each with what can be said from that many runs. */
function SweepChart({ sweep }: { sweep: Sweep }) {
  const [pointed, setPointed] = useState<number | null>(null);
  const { label, unit } = SWEEPS[sweep.parameter];
  const { values } = sweep;
  const points = tried(sweep);
  const [first, last] = [values[0], values[values.length - 1]];
  // Half a step is left free at both ends. The drawing runs from 0 to 100 and is stretched; the text is HTML.
  const width = 100 / values.length;
  const x = (value: number) => width / 2 + ((value - first) / (last - first)) * (100 - width);
  const y = (share: number) => 100 - share * 100;
  const shown = points.find(({ value }) => value === pointed);
  return (
    <figure className="value-chart sweep-chart" aria-label={`${label}と合格の割合`}>
      <figcaption>合格の割合。縦の線は、この回数から 95% の確かさで言える範囲</figcaption>
      <div className="chart-body">
        <div className="chart-axis">
          {[0, 0.5, 1].map((share) => (
            <span key={share} className="chart-tick" style={{ top: `${y(share)}%` }}>
              {percent(share)}%
            </span>
          ))}
        </div>
        <div className="chart-plot">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            {[0, 0.5, 1].map((share) => (
              <line key={share} className="chart-grid" x1="0" x2="100" y1={y(share)} y2={y(share)} />
            ))}
            {points.map(({ value, summary }) => {
              const [low, high] = passRange(summary.passed, summary.total);
              return <line key={value} className="sweep-range" x1={x(value)} x2={x(value)} y1={y(low)} y2={y(high)} />;
            })}
          </svg>
          {points.map(({ value, summary }) => (
            <span key={value} className="chart-dot" style={{ left: `${x(value)}%`, top: `${y(summary.passed / summary.total)}%` }} />
          ))}
          {points.map(({ value }) => (
            <div
              key={value}
              className="sweep-column"
              data-testid="sweep-column"
              style={{ left: `${x(value) - width / 2}%`, width: `${width}%` }}
              onMouseEnter={() => setPointed(value)}
              onMouseLeave={() => setPointed(null)}
            />
          ))}
          {shown && (
            <div
              className="chart-tooltip"
              data-testid="chart-tooltip"
              style={x(shown.value) > 50 ? { right: `${100 - x(shown.value)}%` } : { left: `${x(shown.value)}%` }}
            >
              <strong>
                {shown.value} {unit}
              </strong>
              <span>
                {shown.summary.passed} / {shown.summary.total} 合格（{rangeText(shown.summary.passed, shown.summary.total)}）
              </span>
            </div>
          )}
        </div>
        <div className="sweep-values" aria-hidden="true">
          {values.map((value, i) => (
            // Twenty values leave no room for every label.
            <span key={value} style={{ left: `${x(value)}%` }}>
              {values.length <= 10 || i % 2 === 0 ? value : ''}
            </span>
          ))}
        </div>
        <span className="sweep-axis">
          {label}（{unit}）
        </span>
      </div>
    </figure>
  );
}

/** What came of a sweep, or how far it is. */
export function SweepResult({ sweep }: { sweep: Sweep }) {
  const { label, unit } = SWEEPS[sweep.parameter];
  const { steps, values, settings, state, reason } = sweep;
  const current = steps.at(-1);
  const points = tried(sweep);
  const full = points.filter(({ summary }) => summary.passed === settings.count).map(({ value }) => value);
  return (
    <>
      <div role="status" className="trial-result">
        {state === 'running' && current && (
          <p>
            {label} {current.value} {unit}（{steps.length} / {values.length} 通り目）・
            {Math.min(current.trial.runs.length + 1, settings.count)} / {settings.count} 回目
          </p>
        )}
        {reason !== null && <p className="trial-reason">{reason}</p>}
        {state !== 'running' && points.length > 0 && (
          <p className="trial-score">{full.length > 0 ? `すべて合格した値: ${full.join('・')} ${unit}` : 'すべて合格した値はありません'}</p>
        )}
      </div>
      {points.length > 0 && (
        <>
          <SweepChart sweep={sweep} />
          <p className="device-note">{conditionsText(commonConditions(sweep))}</p>
          <table className="world-results sweep-table" aria-label="値ごとの結果">
            <thead>
              <tr>
                <th scope="col">{label}</th>
                <th scope="col">合格</th>
                <th scope="col">95% の範囲</th>
                <th scope="col">不合格</th>
                <th scope="col">最小のすき間</th>
              </tr>
            </thead>
            <tbody>
              {points.map(({ value, summary }) => (
                <tr key={value}>
                  <th scope="row">
                    {value} {unit}
                  </th>
                  <td>
                    {summary.passed} / {summary.total}
                  </td>
                  <td>{rangeText(summary.passed, summary.total)}</td>
                  <td>{failuresText(summary) || '—'}</td>
                  <td>{summary.lowest === null ? '—' : `${inCm(summary.lowest[0])} cm`}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {full.length > 0 && state !== 'running' && (
            <p className="trial-bound">シミュレーションの中での割合で、実機のものではない。すべて合格でも、言えるのは 95% の範囲まで。回数を増やすと狭まる。</p>
          )}
        </>
      )}
    </>
  );
}
