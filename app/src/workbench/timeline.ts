import { GUI_NODE, nodeKind } from '../ros/rosGraph';

/**
 * 'present': already running when the graph was first seen. 'started' / 'stopped': appeared in
 * or vanished from the graph since the last look.
 */
export type TimelineEventKind = 'present' | 'started' | 'stopped';

export interface TimelineEvent {
  /** Milliseconds, the caller's clock: when the change was noticed, not when it happened. */
  time: number;
  kind: TimelineEventKind;
  node: string;
}

export interface Timeline {
  /** Oldest first. */
  events: readonly TimelineEvent[];
  /** The nodes in the graph at the last look, sorted. */
  running: readonly string[];
}

export const EMPTY_TIMELINE: Timeline = { events: [], running: [] };
export const MAX_EVENTS = 200;

/** Adds what changed between the last look at the graph and this one. */
export function record(timeline: Timeline, nodes: readonly string[], now: number): Timeline {
  const current = [...new Set(nodes)].sort();
  const before = new Set(timeline.running);
  const after = new Set(current);
  const first = timeline === EMPTY_TIMELINE;
  const added: TimelineEvent[] = [
    ...current.filter((node) => !before.has(node)).map((node) => ({ time: now, kind: first ? 'present' : 'started', node }) as const),
    ...timeline.running.filter((node) => !after.has(node)).map((node) => ({ time: now, kind: 'stopped', node }) as const),
  ];
  if (added.length === 0 && !first) return timeline;
  return { events: [...timeline.events, ...added].slice(-MAX_EVENTS), running: current };
}

export interface TimelineBar {
  start: number;
  end: number;
  running: boolean;
  /** The node was running before the timeline began (or its start is no longer kept). */
  sinceBefore: boolean;
}

export interface TimelineLane {
  node: string;
  bars: TimelineBar[];
}

/** One lane per node, with a bar for every stretch it was running; `now` ends the open bars. */
export function lanes(timeline: Timeline, now: number): TimelineLane[] {
  const byNode = new Map<string, TimelineBar[]>();
  const oldest = timeline.events[0]?.time ?? now;
  for (const { time, kind, node } of timeline.events) {
    const bars = byNode.get(node) ?? [];
    byNode.set(node, bars);
    const open = bars.at(-1)?.running ? bars.at(-1)! : null;
    if (kind === 'stopped') {
      if (open) Object.assign(open, { end: time, running: false });
      else bars.push({ start: oldest, end: time, running: false, sinceBefore: true });
    } else if (!open) {
      bars.push({ start: time, end: now, running: true, sinceBefore: kind === 'present' });
    }
  }
  return [...byNode].map(([node, bars]) => ({ node, bars }));
}

const INFRASTRUCTURE = new Set(['/device_manager', '/graph_inspector', '/rosapi', '/rosapi_params', GUI_NODE]);
const ROLES = { device: 'デバイス', controller: '制御', external: '外部', gui: '基盤' } as const;

/** What part a node plays, for the label next to its name. */
export function nodeRole(node: string): string {
  return INFRASTRUCTURE.has(node) ? '基盤' : ROLES[nodeKind(node)];
}
