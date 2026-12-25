import { ServiceConnectionLostError } from '../ros/types';

/**
 * Sends values one at a time, dropping intermediate values pushed while a send
 * is in flight. Keeps slider drags from flooding rosbridge with service calls. A value that
 * waited when the connection ended is dropped: it is not for whatever node answers next.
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
      if (error instanceof ServiceConnectionLostError) this.pending = null;
      this.onError(error instanceof Error ? error : new Error(String(error)));
    } finally {
      this.inFlight = false;
    }
    const next = this.pending;
    this.pending = null;
    if (next) void this.dispatch(next.value);
  }
}
