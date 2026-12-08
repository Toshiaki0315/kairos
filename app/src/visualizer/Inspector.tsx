import type { TopicStats } from './TopicMonitor';

export interface InspectorProps {
  topic: { name: string; type: string } | null;
  stats: TopicStats | null;
}

export function Inspector({ topic, stats }: InspectorProps) {
  if (!topic) {
    return (
      <aside className="inspector">
        <p className="placeholder">エッジかトピックをクリックすると、最新のメッセージと受信レートを表示します。</p>
      </aside>
    );
  }

  return (
    <aside className="inspector" aria-label="インスペクタ">
      <h3>{topic.name}</h3>
      <p className="message-type">{topic.type}</p>
      <dl className="stats">
        <dt>受信レート</dt>
        <dd data-testid="topic-rate">{(stats?.rateHz ?? 0).toFixed(1)} Hz</dd>
        <dt>受信数</dt>
        <dd data-testid="topic-count">{stats?.count ?? 0}</dd>
      </dl>
      <pre data-testid="topic-payload" className="payload">
        {stats?.latest == null ? '未受信' : JSON.stringify(stats.latest, null, 2)}
      </pre>
    </aside>
  );
}
