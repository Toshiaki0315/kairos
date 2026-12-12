import type { ReactNode } from 'react';
import { HISTORY_MS } from './TopicMonitor';
import { segments, ticks, type ValuePoint } from './valueHistory';

export interface ValueChartProps {
  topic: string;
  field: string;
  /** Oldest first. */
  points: readonly ValuePoint[];
  /** The values are true and false, as 1 and 0. */
  boolean?: boolean;
  now: number;
  /** The time pointed at, in milliseconds before now; shared by the charts, so they can be compared. */
  hoverAt: number | null;
  onHover: (at: number | null) => void;
  /** Controls beside the chart's name. */
  children?: ReactNode;
}

/** A pointer this far from a value (ms) is on a silence, not on that value. */
const NEAR_MS = 750;

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} 秒前`;

/** One number of a topic over the last 30 seconds, now at the right edge. */
export function ValueChart({ topic, field, points, boolean = false, now, hoverAt, onHover, children }: ValueChartProps) {
  const format = (value: number) => (boolean ? String(value === 1) : String(Number(value.toFixed(3))));
  const lines = segments(points);
  const drawn = lines.flat();
  const marks = boolean ? [0, 1] : drawn.length > 0 ? ticks(...extent(drawn.map((p) => p.value))) : [];
  const [low, high] = [marks[0], marks[marks.length - 1]];

  // Both axes run from 0 to 100: the drawing is stretched to the room there is, and the text is HTML.
  const x = (time: number) => round(100 - ((now - time) / HISTORY_MS) * 100);
  const y = (value: number) => round(100 - ((value - low) / (high - low)) * 100);

  const pointed = hoverAt === null ? null : nearest(drawn, now - hoverAt);
  const pointedX = hoverAt === null ? 0 : x(pointed?.time ?? now - hoverAt);
  const latest = points.at(-1)?.value;

  return (
    <figure className="value-chart" aria-label={`${topic} の ${field} の推移`}>
      <figcaption>
        <span className="chart-topic">{topic}</span>
        {children}
        <span className="chart-latest" data-testid="chart-latest">
          {latest == null ? '—' : format(latest)}
        </span>
      </figcaption>
      {drawn.length === 0 ? (
        <p className="chart-empty">この 30 秒は値が届いていません</p>
      ) : (
        <div className="chart-body">
          <div className="chart-axis">
            {marks.map((mark) => (
              <span key={mark} className="chart-tick" style={{ top: `${y(mark)}%` }}>
                {format(mark)}
              </span>
            ))}
          </div>
          <div
            className="chart-plot"
            data-testid="chart-plot"
            onMouseMove={(e) => {
              const { left, width } = e.currentTarget.getBoundingClientRect();
              const ratio = Math.min(1, Math.max(0, (e.clientX - left) / width));
              onHover((1 - ratio) * HISTORY_MS);
            }}
            onMouseLeave={() => onHover(null)}
          >
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              {marks.map((mark) => (
                <line key={mark} className="chart-grid" x1="0" x2="100" y1={y(mark)} y2={y(mark)} />
              ))}
              {lines.map((line) => (
                <path key={line[0].time} className="value-line" d={linePath(line.map((p) => [x(p.time), y(p.value)]))} />
              ))}
              {hoverAt !== null && <line className="chart-crosshair" x1={pointedX} x2={pointedX} y1="0" y2="100" />}
            </svg>
            {pointed && <span className="chart-dot" style={{ left: `${pointedX}%`, top: `${y(pointed.value)}%` }} />}
            {hoverAt !== null && (
              <div
                className="chart-tooltip"
                data-testid="chart-tooltip"
                style={pointedX > 50 ? { right: `${100 - pointedX}%` } : { left: `${pointedX}%` }}
              >
                <strong>{pointed ? format(pointed.value) : '値なし'}</strong>
                <span>{seconds(pointed ? now - pointed.time : hoverAt)}</span>
              </div>
            )}
          </div>
          <div className="chart-times">
            <span>30 秒前</span>
            <span>いま</span>
          </div>
        </div>
      )}
    </figure>
  );
}

const round = (n: number) => Math.round(n * 1000) / 1000;

const extent = (values: number[]): [number, number] => [Math.min(...values), Math.max(...values)];

/** A value on its own is a line of no length, which its round ends draw as a dot. */
function linePath(points: (readonly [number, number])[]): string {
  const [first, ...rest] = points;
  return `M${first.join(' ')} ${(rest.length > 0 ? rest : [first]).map((p) => `L${p.join(' ')}`).join(' ')}`;
}

function nearest(points: { time: number; value: number }[], time: number) {
  let best: { time: number; value: number } | null = null;
  for (const point of points) {
    if (best === null || Math.abs(point.time - time) <= Math.abs(best.time - time)) best = point;
  }
  return best && Math.abs(best.time - time) <= NEAR_MS ? best : null;
}
