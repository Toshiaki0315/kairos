export interface TopicStats {
  latest: unknown;
  count: number;
  rateHz: number;
  lastReceivedAt: number | null;
}

/** A message and when it came. */
export interface HistorySample {
  time: number;
  message: unknown;
}

/** How far back the value chart looks. */
export const HISTORY_MS = 30_000;
/** 100 Hz for 30 s. */
const MAX_HISTORY = 3_000;

interface TopicRecord {
  latest: unknown;
  count: number;
  /** Receive times inside the rate window, oldest first. */
  times: number[];
  /** The messages of the last HISTORY_MS, oldest first. */
  history: HistorySample[];
}

/** Tracks the latest payload, the receive rate (Hz) and the recent messages of each topic. */
export class TopicMonitor {
  private readonly records = new Map<string, TopicRecord>();
  private readonly windowMs: number;
  private readonly maxHistory: number;

  constructor(options: { windowMs?: number; maxHistory?: number } = {}) {
    this.windowMs = options.windowMs ?? 2000;
    this.maxHistory = options.maxHistory ?? MAX_HISTORY;
  }

  record(topic: string, message: unknown, now: number): void {
    const record = this.records.get(topic) ?? { latest: null, count: 0, times: [], history: [] };
    record.latest = message;
    record.count += 1;
    record.times.push(now);
    record.history.push({ time: now, message });
    if (record.history.length > this.maxHistory) record.history.shift();
    this.prune(record, now);
    this.records.set(topic, record);
  }

  getStats(topic: string, now: number): TopicStats {
    const record = this.records.get(topic);
    if (!record) return { latest: null, count: 0, rateHz: 0, lastReceivedAt: null };
    this.prune(record, now);
    return {
      latest: record.latest,
      count: record.count,
      rateHz: rate(record.times),
      lastReceivedAt: record.times.at(-1) ?? null,
    };
  }

  /** The messages of the last HISTORY_MS, oldest first. */
  getHistory(topic: string, now: number): HistorySample[] {
    const record = this.records.get(topic);
    if (!record) return [];
    this.prune(record, now);
    return [...record.history];
  }

  private prune(record: TopicRecord, now: number): void {
    const cutoff = now - this.windowMs;
    while (record.times.length > 0 && record.times[0] <= cutoff) record.times.shift();
    const oldest = now - HISTORY_MS;
    while (record.history.length > 0 && record.history[0].time < oldest) record.history.shift();
  }
}

function rate(times: number[]): number {
  if (times.length < 2) return 0;
  const spanMs = times[times.length - 1] - times[0];
  return spanMs > 0 ? ((times.length - 1) * 1000) / spanMs : 0;
}
