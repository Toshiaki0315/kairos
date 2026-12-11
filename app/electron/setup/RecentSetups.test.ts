import { describe, expect, it, vi } from 'vitest';
import { MAX_RECENT_SETUPS, RecentSetups, type RecentStore } from './RecentSetups';

function make(saved: string | null = null) {
  const store: RecentStore = {
    read: vi.fn(async () => saved),
    write: vi.fn(async () => {}),
  };
  return { recent: new RecentSetups(store), store };
}

const written = (store: RecentStore) => JSON.parse(vi.mocked(store.write).mock.calls.at(-1)![0]);

describe('RecentSetups', () => {
  it('starts from the list it saved last time', async () => {
    const { recent } = make(JSON.stringify({ paths: ['/docs/a.json', '/docs/b.json'] }));
    await recent.load();

    expect(recent.list()).toEqual(['/docs/a.json', '/docs/b.json']);
    expect(recent.has('/docs/b.json')).toBe(true);
    expect(recent.has('/docs/c.json')).toBe(false);
  });

  it('starts empty when there is no list yet, or it cannot be read as one', async () => {
    for (const saved of [null, 'not json', '{"paths":"x"}', '{"paths":[1,"/docs/a.json"]}']) {
      const { recent } = make(saved);
      await recent.load();
      expect(recent.list()).toEqual(saved?.includes('/docs/a.json') ? ['/docs/a.json'] : []);
    }
  });

  it('puts the setup used last first, once, keeps the newest few and saves the list', async () => {
    const { recent, store } = make();
    for (let i = 1; i <= MAX_RECENT_SETUPS; i++) await recent.add(`/docs/${i}.json`);
    await recent.add('/docs/2.json');
    await recent.add('/docs/new.json');

    expect(recent.list()).toEqual(['/docs/new.json', '/docs/2.json', '/docs/5.json', '/docs/4.json', '/docs/3.json']);
    expect(written(store)).toEqual({ paths: recent.list() });
  });

  it('drops one setup, or all of them', async () => {
    const { recent, store } = make(JSON.stringify({ paths: ['/docs/a.json', '/docs/b.json'] }));
    await recent.load();

    await recent.remove('/docs/a.json');
    expect(recent.list()).toEqual(['/docs/b.json']);
    await recent.clear();
    expect(recent.list()).toEqual([]);
    expect(written(store)).toEqual({ paths: [] });
  });

  it('tells its listeners when the list changes', async () => {
    const { recent } = make();
    const listener = vi.fn();
    const stop = recent.onChange(listener);

    await recent.add('/docs/a.json');
    await recent.remove('/docs/missing.json');
    expect(listener).toHaveBeenCalledTimes(1);

    stop();
    await recent.clear();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('keeps the list for this run when it cannot be saved', async () => {
    const { recent, store } = make();
    vi.mocked(store.write).mockRejectedValue(new Error('EACCES: permission denied'));

    await expect(recent.add('/docs/a.json')).resolves.toBeUndefined();
    expect(recent.list()).toEqual(['/docs/a.json']);
  });
});
