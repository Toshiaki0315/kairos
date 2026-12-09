import type { TopicStats } from './TopicMonitor';

export interface InspectorProps {
  topic: { name: string; type: string } | null;
  stats: TopicStats | null;
  /** When given, offers to open the topic in the topic injector. */
  onSendTo?: (topic: { name: string; type: string }) => void;
}

export function Inspector({ topic, stats, onSendTo }: InspectorProps) {
  if (!topic) {
    return (
      <aside className="inspector">
        <p className="placeholder">エッジかトピックをクリックすると、最新のメッセージと受信レートを表示します。</p>
      </aside>
    );
  }

  return (
    <aside className="inspector" aria-label="インスペクタ">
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
    </aside>
  );
}
