import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { answered } from './answered';

describe('answered', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('comes to what the call does, and leaves no timer behind', async () => {
    await expect(answered(Promise.resolve(42))).resolves.toBe(42);
    await expect(answered(Promise.reject(new Error('no such node')))).rejects.toThrow('no such node');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('fails when no answer comes in three seconds', async () => {
    const failed = expect(answered(new Promise(() => {}))).rejects.toThrow('応答がありません');
    await vi.advanceTimersByTimeAsync(2999);
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    await failed;
  });

  it('stops counting when nobody waits for the answer any more', async () => {
    const given = new AbortController();
    const settled = vi.fn();
    answered(new Promise(() => {}), given.signal).then(settled, settled);

    given.abort();
    await vi.advanceTimersByTimeAsync(5000);

    expect(vi.getTimerCount()).toBe(0);
    expect(settled).not.toHaveBeenCalled();
  });
});
