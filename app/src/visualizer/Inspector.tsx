import { useState } from 'react';
import type { HistorySample, TopicStats } from './TopicMonitor';
import { ValueChart } from './ValueChart';
import { defaultField, isBooleanField, numericFields, pointsOf } from './valueHistory';

export interface InspectorProps {
  topic: { name: string; type: string } | null;
  stats: TopicStats | null;
  /** The clock of the history, in milliseconds. */
  now?: number;
  /** The recent messages of a topic, for the value chart. */
  historyOf?: (topic: string) => HistorySample[];
  /** When given, offers to open the topic in the topic injector. */
  onSendTo?: (topic: { name: string; type: string }) => void;
}

interface Charted {
  topic: string;
  field: string;
}

const NO_HISTORY = () => [];

export function Inspector({ topic, stats, now = 0, historyOf = NO_HISTORY, onSendTo }: InspectorProps) {
  // The number picked for each topic, where it is not the default one.
  const [picked, setPicked] = useState<Record<string, string>>({});
  // A chart kept on screen, to compare it with the topics selected after it.
  const [kept, setKept] = useState<Charted | null>(null);
  const [hoverAt, setHoverAt] = useState<number | null>(null);

  const fields = numericFields(stats?.latest);
  const choice = topic && picked[topic.name];
  const field = choice && fields.includes(choice) ? choice : defaultField(fields);
  const shown: Charted | null = topic && field !== null ? { topic: topic.name, field } : null;
  const shownIsKept = kept !== null && kept.topic === shown?.topic && kept.field === shown.field;

  const chartProps = ({ topic: name, field: path }: Charted) => {
    const history = historyOf(name);
    return {
      topic: name,
      field: path,
      points: pointsOf(history, path),
      boolean: isBooleanField(history, path),
      now,
      hoverAt,
      onHover: setHoverAt,
    };
  };
  const letGo = (
    <button type="button" onClick={() => setKept(null)}>
      外す
    </button>
  );

  const charts = (kept || shown) && (
    <div className="value-charts">
      {kept && !shownIsKept && (
        <ValueChart {...chartProps(kept)}>
          <span className="chart-field">{kept.field}</span>
          {letGo}
        </ValueChart>
      )}
      {shown && (
        <ValueChart {...chartProps(shown)}>
          {fields.length > 1 ? (
            <select
              aria-label="グラフにする値"
              value={shown.field}
              onChange={(e) => setPicked({ ...picked, [shown.topic]: e.target.value })}
            >
              {fields.map((f) => (
                <option key={f}>{f}</option>
              ))}
            </select>
          ) : (
            <span className="chart-field">{shown.field}</span>
          )}
          {shownIsKept ? (
            letGo
          ) : (
            <button
              type="button"
              title="このグラフを残して、次に選ぶトピックのグラフと上下に並べます"
              onClick={() => setKept(shown)}
            >
              残して比べる
            </button>
          )}
        </ValueChart>
      )}
    </div>
  );

  if (!topic) {
    return (
      <aside className="inspector">
        <p className="placeholder">エッジかトピックをクリックすると、最新のメッセージと受信レート、値の推移を表示します。</p>
        {charts}
      </aside>
    );
  }

  return (
    <aside className="inspector" aria-label="インスペクタ">
      <div className="inspector-body">
        <div>
          <div className="inspector-header">
            <div>
              <h3>{topic.name}</h3>
              <p className="message-type">{topic.type}</p>
            </div>
            {onSendTo && (
              <button type="button" onClick={() => onSendTo(topic)}>
                このトピックに送信
              </button>
            )}
          </div>
          <dl className="stats">
            <dt>受信レート</dt>
            <dd data-testid="topic-rate">{(stats?.rateHz ?? 0).toFixed(1)} Hz</dd>
            <dt>受信数</dt>
            <dd data-testid="topic-count">{stats?.count ?? 0}</dd>
          </dl>
          <pre data-testid="topic-payload" className="payload">
            {stats?.latest == null ? '未受信' : JSON.stringify(stats.latest, null, 2)}
          </pre>
        </div>
        {charts}
      </div>
    </aside>
  );
}
