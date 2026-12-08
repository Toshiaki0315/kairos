export interface TopicStats {
  latest: unknown;
  count: number;
  rateHz: number;
  lastReceivedAt: number | null;
}

interface TopicRecord {
  latest: unknown;
  count: number;
  /** Receive times inside the rate window, oldest first. */
  times: number[];
}

/** Tracks the latest payload and receive rate (Hz) of each topic. */
export class TopicMonitor {
  private readonly records = new Map<string, TopicRecord>();
  private readonly windowMs: number;

  constructor(options: { windowMs?: number } = {}) {
    this.windowMs = options.windowMs ?? 2000;
  }

  record(topic: string, message: unknown, now: number): void {
    const record = this.records.get(topic) ?? { latest: null, count: 0, times: [] };
    record.latest = message;
    record.count += 1;
    record.times.push(now);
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

  private prune(record: TopicRecord, now: number): void {
    const cutoff = now - this.windowMs;
    while (record.times.length > 0 && record.times[0] <= cutoff) record.times.shift();
  }
}

function rate(times: number[]): number {
  if (times.length < 2) return 0;
  const spanMs = times[times.length - 1] - times[0];
  return spanMs > 0 ? ((times.length - 1) * 1000) / spanMs : 0;
}
