import type { RosClient } from './types';

export interface RosConnectionOptions {
  /** Delay before reconnecting after the connection drops. */
  retryMs?: number;
}

/**
 * Keeps a RosClient connected: rosbridge only becomes reachable a few seconds
 * after the container starts, and may restart while the app is open.
 */
export class RosConnection {
  private active = false;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private unsubscribe: (() => void) | null = null;
  private readonly retryMs: number;

  constructor(
    private readonly client: RosClient,
    private readonly url: string,
    options: RosConnectionOptions = {},
  ) {
    this.retryMs = options.retryMs ?? 2000;
  }

  start(): void {
    if (this.active) return;
    this.active = true;
    this.unsubscribe = this.client.onConnectionChange((state) => {
      if (state === 'disconnected') this.scheduleRetry();
    });
    this.client.connect(this.url);
  }

  stop(): void {
    this.active = false;
    this.unsubscribe?.();
    this.unsubscribe = null;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.client.close();
  }

  private scheduleRetry(): void {
    if (!this.active || this.retryTimer) return;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (this.active) this.client.connect(this.url);
    }, this.retryMs);
  }
}
