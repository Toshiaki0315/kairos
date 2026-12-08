/**
 * Sends values one at a time, dropping intermediate values pushed while a send
 * is in flight. Keeps slider drags from flooding rosbridge with service calls.
 */
export class LatestValueSender<T> {
  private inFlight = false;
  private pending: { value: T } | null = null;

  constructor(
    private readonly send: (value: T) => Promise<void>,
    private readonly onError: (error: Error) => void = () => {},
  ) {}

  push(value: T): void {
    if (this.inFlight) {
      this.pending = { value };
      return;
    }
    void this.dispatch(value);
  }

  private async dispatch(value: T): Promise<void> {
    this.inFlight = true;
    try {
      await this.send(value);
    } catch (error) {
      this.onError(error instanceof Error ? error : new Error(String(error)));
    } finally {
      this.inFlight = false;
    }
    const next = this.pending;
    this.pending = null;
    if (next) void this.dispatch(next.value);
  }
}
