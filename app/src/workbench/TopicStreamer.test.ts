import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeRosClient } from '../ros/testing/FakeRosClient';
import { TopicStreamer } from './TopicStreamer';

const FLOAT32 = 'std_msgs/msg/Float32';

describe('TopicStreamer', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('publishes a single message, reusing one publisher for the same topic', () => {
    const client = new FakeRosClient();
    const streamer = new TopicStreamer(client);

    streamer.sendOnce('/x', FLOAT32, { data: 1 });
    streamer.sendOnce('/x', FLOAT32, { data: 2 });

    expect(client.published.map((p) => p.message)).toEqual([{ data: 1 }, { data: 2 }]);
    expect(client.createPublisher).toHaveBeenCalledTimes(1);
  });

  it('closes the old publisher when the topic or type changes', () => {
    const client = new FakeRosClient();
    const streamer = new TopicStreamer(client);

    streamer.sendOnce('/x', FLOAT32, { data: 1 });
    streamer.sendOnce('/y', FLOAT32, { data: 1 });

    expect([...client.openPublishers]).toEqual(['/y']);
  });

  it('streams the latest message at the given rate until stopped', () => {
    const client = new FakeRosClient();
    const streamer = new TopicStreamer(client);
    let value = 1;

    streamer.start('/x', FLOAT32, () => ({ data: value }), 10);
    expect(streamer.isStreaming()).toBe(true);
    expect(client.published).toHaveLength(1);

    vi.advanceTimersByTime(100);
    value = 2;
    vi.advanceTimersByTime(100);
    expect(client.published.map((p) => p.message)).toEqual([{ data: 1 }, { data: 1 }, { data: 2 }]);

    streamer.stop();
    vi.advanceTimersByTime(1000);
    expect(client.published).toHaveLength(3);
    expect(streamer.isStreaming()).toBe(false);
  });

  it('restarting replaces the previous stream instead of adding a second one', () => {
    const client = new FakeRosClient();
    const streamer = new TopicStreamer(client);

    streamer.start('/x', FLOAT32, () => ({ data: 1 }), 10);
    streamer.start('/x', FLOAT32, () => ({ data: 1 }), 1);
    vi.advanceTimersByTime(1000);

    expect(client.published).toHaveLength(3); // one at each start, one after 1 s
  });

  it('dispose stops streaming and withdraws the publisher', () => {
    const client = new FakeRosClient();
    const streamer = new TopicStreamer(client);
    streamer.start('/x', FLOAT32, () => ({ data: 1 }), 10);

    streamer.dispose();
    vi.advanceTimersByTime(1000);

    expect(client.published).toHaveLength(1);
    expect(client.openPublishers.size).toBe(0);
  });

  it('withdraws the publisher once nothing has been sent for a while', () => {
    const client = new FakeRosClient();
    const streamer = new TopicStreamer(client, { idleCloseMs: 2000 });

    streamer.sendOnce('/x', FLOAT32, { data: 1 });
    vi.advanceTimersByTime(1500);
    streamer.sendOnce('/x', FLOAT32, { data: 2 });
    vi.advanceTimersByTime(1500);
    expect(client.openPublishers.size).toBe(1);

    vi.advanceTimersByTime(600);
    expect(client.openPublishers.size).toBe(0);

    streamer.sendOnce('/x', FLOAT32, { data: 3 });
    expect(client.published).toHaveLength(3);
    expect(client.createPublisher).toHaveBeenCalledTimes(2);
  });

  it('keeps the publisher while streaming and withdraws it after stopping', () => {
    const client = new FakeRosClient();
    const streamer = new TopicStreamer(client, { idleCloseMs: 2000 });

    streamer.start('/x', FLOAT32, () => ({ data: 1 }), 1);
    vi.advanceTimersByTime(5000);
    expect(client.openPublishers.size).toBe(1);

    streamer.stop();
    vi.advanceTimersByTime(2000);
    expect(client.openPublishers.size).toBe(0);
  });
});
