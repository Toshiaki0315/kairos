import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { vi } from 'vitest';
import { RosConnection } from './RosConnection';
import { FakeRosClient } from './testing/FakeRosClient';

const URL = 'ws://localhost:9090';

describe('RosConnection', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('connects immediately on start', () => {
    const client = new FakeRosClient();
    new RosConnection(client, URL).start();
    expect(client.connect).toHaveBeenCalledWith(URL);
  });

  it('retries after the interval when the connection drops', () => {
    const client = new FakeRosClient();
    new RosConnection(client, URL, { retryMs: 2000 }).start();

    client.setState('disconnected');
    vi.advanceTimersByTime(1999);
    expect(client.connect).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(client.connect).toHaveBeenCalledTimes(2);
  });

  it('does not schedule duplicate retries for repeated disconnect events', () => {
    const client = new FakeRosClient();
    new RosConnection(client, URL, { retryMs: 1000 }).start();

    client.setState('disconnected');
    client.setState('disconnected');
    vi.advanceTimersByTime(1000);

    expect(client.connect).toHaveBeenCalledTimes(2);
  });

  it('stops retrying and closes the client on stop', () => {
    const client = new FakeRosClient();
    const connection = new RosConnection(client, URL, { retryMs: 1000 });
    connection.start();
    client.setState('disconnected');

    connection.stop();
    vi.advanceTimersByTime(5000);

    expect(client.close).toHaveBeenCalled();
    expect(client.connect).toHaveBeenCalledTimes(1);
  });
});
