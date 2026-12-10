import { useEffect, useRef, useState } from 'react';
import { EMPTY_TIMELINE, lanes, nodeRole, record, type TimelineEventKind } from './timeline';

export interface TimelinePanelProps {
  /** The name of every node in the ROS graph; null while the graph is not known. */
  nodes: readonly string[] | null;
}

const KIND_LABELS: Record<TimelineEventKind, string> = { present: '稼働中', started: '起動', stopped: '終了' };
/** How often the panel's clock moves on; a change in the graph is stamped with this clock. */
const TICK_MS = 500;

const two = (value: number) => String(value).padStart(2, '0');
function clock(time: number): string {
  const date = new Date(time);
  return `${two(date.getHours())}:${two(date.getMinutes())}:${two(date.getSeconds())}`;
}
const percent = (part: number, whole: number) => `${+((part / whole) * 100).toFixed(2)}%`;

/**
 * A timeline of the nodes: which were running, which started and which ended, and when. It
 * shows what a launch file sets going, and what adding or removing a device does to the graph.
 * Times are when the app noticed the change (it looks at the graph about once a second), to
 * the half second.
 */
export function TimelinePanel({ nodes }: TimelinePanelProps) {
  const [timeline, setTimeline] = useState(EMPTY_TIMELINE);
  const [now, setNow] = useState(() => Date.now());

  // The list is a new array on every look at the graph; only a change of its content counts.
  const key = nodes === null ? null : [...nodes].sort().join('\n');
  const [seenKey, setSeenKey] = useState<string | null>(null);
  if (nodes !== null && key !== seenKey) {
    setSeenKey(key);
    setTimeline(record(timeline, nodes, now));
  }

  // A new line goes to the bottom of the list: bring it into view.
  const eventList = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const list = eventList.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [timeline]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, []);

  const clear = () => {
    // With the graph unknown, the next look at it starts the timeline afresh.
    if (nodes === null) setSeenKey(null);
    setTimeline(nodes === null ? EMPTY_TIMELINE : record(EMPTY_TIMELINE, nodes, now));
  };

  if (timeline === EMPTY_TIMELINE) {
    return <p className="console-notice">ROS 2 を起動すると、ノードが起動・終了した順にここに並びます。</p>;
  }

  const origin = timeline.events[0]?.time ?? now;
  const end = Math.max(now, timeline.events.at(-1)?.time ?? now);
  const span = Math.max(end - origin, 1);

  return (
    <div className="timeline">
      <div className="timeline-bar-row">
        <span className="action-caption">稼働中 {timeline.running.length} ノード</span>
        <span className="action-caption">
          {clock(origin)} から {((end - origin) / 1000).toFixed(0)} 秒
        </span>
        <button type="button" onClick={clear}>
          クリア
        </button>
      </div>
      <div className="timeline-body">
        <ul className="timeline-lanes" aria-label="ノードごとの帯">
          {lanes(timeline, end).map(({ node, bars }) => (
            <li key={node} data-node={node}>
              <span className="timeline-node" title={node}>
                {node}
              </span>
              <span className="timeline-track">
                {bars.map((bar) => (
                  <span
                    key={bar.start}
                    className={`timeline-bar${bar.running ? ' running' : ''}`}
                    style={{ left: percent(bar.start - origin, span), width: percent(bar.end - bar.start, span) }}
                  />
                ))}
              </span>
            </li>
          ))}
        </ul>
        <ol className="timeline-events" aria-label="できごと" ref={eventList}>
          {timeline.events.map((event, i) => (
            <li key={`${event.time}-${event.kind}-${event.node}-${i}`} className={event.kind}>
              <span className="timeline-time">{clock(event.time)}</span>
              <span className="timeline-offset">+{((event.time - origin) / 1000).toFixed(1)} s</span>
              <span className="timeline-kind">{KIND_LABELS[event.kind]}</span>
              <span className="timeline-name">{event.node}</span>
              <span className="timeline-role">{nodeRole(event.node)}</span>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
