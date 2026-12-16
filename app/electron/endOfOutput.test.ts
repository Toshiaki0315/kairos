import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { afterItsOutput, END_WAIT_MS } from './endOfOutput';

/** The two ways from the main process: the answer to a call, and the messages it sends meanwhile. */
function ways() {
  const listeners = new Set<(token: string) => void>();
  let answer!: (value: string) => void;
  let refuse!: (reason: Error) => void;
  const tokens: string[] = [];
  const call = (token: string) => {
    tokens.push(token);
    return new Promise<string>((resolve, reject) => {
      answer = resolve;
      refuse = reject;
    });
  };
  const onEnded = (listener: (token: string) => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  };
  return {
    call,
    onEnded,
    tokens,
    answer: (value: string) => answer(value),
    refuse: (reason: Error) => refuse(reason),
    ended: (token: string) => listeners.forEach((listener) => listener(token)),
    listening: () => listeners.size,
  };
}

describe('afterItsOutput', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('gives the answer only once the mark that ends the output has come too', async () => {
    // The answer can overtake the output, which comes another way; the mark comes the way the
    // output does, so everything before it is there when it is.
    const way = ways();
    const done = vi.fn();
    void afterItsOutput(way.onEnded, way.call).then(done);

    way.answer('exit 0');
    await vi.advanceTimersByTimeAsync(100);
    expect(done).not.toHaveBeenCalled();

    way.ended(way.tokens[0]);
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toHaveBeenCalledExactlyOnceWith('exit 0');
    expect(way.listening()).toBe(0);
  });

  it('takes the mark that came before the answer', async () => {
    const way = ways();
    const done = vi.fn();
    void afterItsOutput(way.onEnded, way.call).then(done);

    way.ended(way.tokens[0]);
    way.answer('exit 0');
    await vi.advanceTimersByTimeAsync(0);

    expect(done).toHaveBeenCalledExactlyOnceWith('exit 0');
  });

  it('tells its own mark from that of another call', async () => {
    const first = ways();
    const done = vi.fn();
    void afterItsOutput(first.onEnded, first.call).then(done);
    const second = ways();
    void afterItsOutput(second.onEnded, second.call);
    expect(second.tokens[0]).not.toBe(first.tokens[0]);

    first.answer('exit 0');
    first.ended(second.tokens[0]);
    await vi.advanceTimersByTimeAsync(100);

    expect(done).not.toHaveBeenCalled();
  });

  it('does not wait for a mark for ever, should none come', async () => {
    const way = ways();
    const done = vi.fn();
    void afterItsOutput(way.onEnded, way.call).then(done);

    way.answer('exit 0');
    await vi.advanceTimersByTimeAsync(END_WAIT_MS);

    expect(done).toHaveBeenCalledExactlyOnceWith('exit 0');
    expect(way.listening()).toBe(0);
  });

  it('passes on a call that was refused, without waiting', async () => {
    const way = ways();
    const failed = vi.fn();
    void afterItsOutput(way.onEnded, way.call).catch(failed);

    way.refuse(new Error('not from the app'));
    await vi.advanceTimersByTimeAsync(0);

    expect(failed).toHaveBeenCalledExactlyOnceWith(new Error('not from the app'));
    expect(way.listening()).toBe(0);
  });
});
