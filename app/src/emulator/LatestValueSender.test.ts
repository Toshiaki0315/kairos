import { describe, expect, it, vi } from 'vitest';
import { ServiceConnectionLostError } from '../ros/types';
import { LatestValueSender } from './LatestValueSender';

function deferred() {
  let resolve!: () => void;
  let reject!: (e: Error) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('LatestValueSender', () => {
  it('sends the first value immediately', () => {
    const send = vi.fn(() => Promise.resolve());
    new LatestValueSender(send).push(1);
    expect(send).toHaveBeenCalledWith(1);
  });

  it('coalesces values pushed while a send is in flight and sends only the latest', async () => {
    const first = deferred();
    const send = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValue(undefined);
    const sender = new LatestValueSender<number>(send);

    sender.push(1);
    sender.push(2);
    sender.push(3);
    expect(send).toHaveBeenCalledTimes(1);

    first.resolve();
    await flush();

    expect(send.mock.calls).toEqual([[1], [3]]);
  });

  it('reports errors and keeps sending pending values', async () => {
    const first = deferred();
    const send = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValue(undefined);
    const onError = vi.fn();
    const sender = new LatestValueSender<number>(send, onError);

    sender.push(1);
    sender.push(2);
    first.reject(new Error('boom'));
    await flush();

    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: 'boom' }));
    expect(send.mock.calls).toEqual([[1], [2]]);
  });

  it('forgets the pending value when the connection ended, and sends again afterwards', async () => {
    const first = deferred();
    const send = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValue(undefined);
    const onError = vi.fn();
    const sender = new LatestValueSender<number>(send, onError);

    // On a new connection the control starts from the node's own value, so 2 would be old.
    sender.push(1);
    sender.push(2);
    first.reject(new ServiceConnectionLostError('/sensors/front/set_parameters'));
    await flush();
    expect(send.mock.calls).toEqual([[1]]);
    expect(onError).toHaveBeenCalledTimes(1);

    sender.push(3);
    expect(send.mock.calls).toEqual([[1], [3]]);
  });
});
