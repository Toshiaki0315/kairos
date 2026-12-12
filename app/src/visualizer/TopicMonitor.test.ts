import { describe, expect, it } from 'vitest';
import { TopicMonitor } from './TopicMonitor';

describe('TopicMonitor', () => {
  it('reports empty stats for a topic with no messages', () => {
    expect(new TopicMonitor().getStats('/cmd_vel', 0)).toEqual({
      latest: null,
      count: 0,
      rateHz: 0,
      lastReceivedAt: null,
    });
  });

  it('keeps the latest message and the total count', () => {
    const monitor = new TopicMonitor();
    monitor.record('/sensor/distance', { data: 1 }, 0);
    monitor.record('/sensor/distance', { data: 2 }, 100);

    expect(monitor.getStats('/sensor/distance', 100)).toMatchObject({
      latest: { data: 2 },
      count: 2,
      lastReceivedAt: 100,
    });
  });

  it('computes the receive rate over the recent window', () => {
    const monitor = new TopicMonitor({ windowMs: 2000 });
    for (let t = 0; t <= 3000; t += 100) monitor.record('/sensor/distance', { data: t }, t);

    expect(monitor.getStats('/sensor/distance', 3000).rateHz).toBeCloseTo(10, 5);
  });

  it('drops the rate to zero once messages stop arriving', () => {
    const monitor = new TopicMonitor({ windowMs: 2000 });
    for (let t = 0; t <= 1000; t += 100) monitor.record('/cmd_vel', {}, t);

    expect(monitor.getStats('/cmd_vel', 3500).rateHz).toBe(0);
    expect(monitor.getStats('/cmd_vel', 3500).count).toBe(11);
  });

  it('tracks topics independently', () => {
    const monitor = new TopicMonitor();
    monitor.record('/a', { v: 1 }, 0);
    expect(monitor.getStats('/b', 0).count).toBe(0);
  });

  describe('getHistory', () => {
    it('keeps the messages of the last 30 seconds, oldest first', () => {
      const monitor = new TopicMonitor();
      for (const t of [0, 1_000, 31_000]) monitor.record('/cmd_vel', { t }, t);

      expect(monitor.getHistory('/cmd_vel', 31_000)).toEqual([
        { time: 1_000, message: { t: 1_000 } },
        { time: 31_000, message: { t: 31_000 } },
      ]);
      expect(monitor.getHistory('/cmd_vel', 60_000)).toEqual([{ time: 31_000, message: { t: 31_000 } }]);
    });

    it('is empty for a topic with no messages', () => {
      expect(new TopicMonitor().getHistory('/cmd_vel', 0)).toEqual([]);
    });

    it('keeps no more than a limit, so a fast topic cannot fill the memory', () => {
      const monitor = new TopicMonitor({ maxHistory: 3 });
      for (let t = 0; t < 10; t++) monitor.record('/fast', t, t);

      expect(monitor.getHistory('/fast', 10).map((s) => s.message)).toEqual([7, 8, 9]);
    });
  });
});
