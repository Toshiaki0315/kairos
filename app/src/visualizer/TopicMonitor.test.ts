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
});
