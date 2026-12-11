/** How many setups the file menu lists under 最近使った組み合わせ. */
export const MAX_RECENT_SETUPS = 5;

/** Where the list is kept between runs: a small JSON file in the app's own folder. */
export interface RecentStore {
  /** The saved text, or null when there is none yet. */
  read(): Promise<string | null>;
  write(text: string): Promise<void>;
}

/** The setup files saved or opened last, newest first; the file menu lists them. */
export class RecentSetups {
  private paths: string[] = [];
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly store: RecentStore,
    private readonly max = MAX_RECENT_SETUPS,
  ) {}

  /** Reads the list saved last time; one that cannot be read as a list starts empty. */
  async load(): Promise<void> {
    try {
      const saved = JSON.parse((await this.store.read()) ?? '{}') as { paths?: unknown };
      const paths = Array.isArray(saved.paths) ? saved.paths : [];
      this.paths = paths.filter((p): p is string => typeof p === 'string').slice(0, this.max);
    } catch {
      this.paths = [];
    }
  }

  list(): readonly string[] {
    return this.paths;
  }

  has(path: string): boolean {
    return this.paths.includes(path);
  }

  /** Puts `path` first. */
  add(path: string): Promise<void> {
    return this.update([path, ...this.paths.filter((p) => p !== path)].slice(0, this.max));
  }

  remove(path: string): Promise<void> {
    return this.has(path) ? this.update(this.paths.filter((p) => p !== path)) : Promise.resolve();
  }

  clear(): Promise<void> {
    return this.update([]);
  }

  /** Calls `listener` after each change; returns how to stop. */
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private async update(paths: string[]): Promise<void> {
    this.paths = paths;
    this.listeners.forEach((listener) => listener());
    // Not saved, the list still serves this run: losing it is not worth an error.
    await this.store.write(`${JSON.stringify({ paths })}\n`).catch(() => {});
  }
}
