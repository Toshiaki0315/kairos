import type { RosClient, RosPublisher } from '../ros/types';

/** How long the GUI keeps its publisher after the last message, so quick repeat sends reuse it. */
export const IDLE_CLOSE_MS = 2000;

/**
 * Publishes messages the user writes in the topic injector: once, or repeatedly
 * at a fixed rate. Keeps one publisher per topic and type, so the GUI shows up
 * in the graph as a single extra publisher, and withdraws it once idle so the
 * graph stops showing a publisher that sends nothing.
 */
export class TopicStreamer {
  private publisher: { topic: string; messageType: string; handle: RosPublisher } | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly idleCloseMs: number;

  constructor(
    private readonly client: RosClient,
    options: { idleCloseMs?: number } = {},
  ) {
    this.idleCloseMs = options.idleCloseMs ?? IDLE_CLOSE_MS;
  }

  sendOnce(topic: string, messageType: string, message: unknown): void {
    this.publisherFor(topic, messageType).publish(message);
    if (!this.isStreaming()) this.scheduleRelease();
  }

  /** Publishes now and then every 1/rateHz seconds, reading the message each time. */
  start(topic: string, messageType: string, getMessage: () => unknown, rateHz: number): void {
    this.stop();
    this.cancelRelease();
    const publisher = this.publisherFor(topic, messageType);
    publisher.publish(getMessage());
    this.timer = setInterval(() => publisher.publish(getMessage()), 1000 / rateHz);
  }

  stop(): void {
    if (this.timer === null) return;
    clearInterval(this.timer);
    this.timer = null;
    this.scheduleRelease();
  }

  isStreaming(): boolean {
    return this.timer !== null;
  }

  dispose(): void {
    this.stop();
    this.release();
  }

  private scheduleRelease(): void {
    this.cancelRelease();
    this.idleTimer = setTimeout(() => this.release(), this.idleCloseMs);
  }

  private cancelRelease(): void {
    if (this.idleTimer !== null) clearTimeout(this.idleTimer);
    this.idleTimer = null;
  }

  private release(): void {
    this.cancelRelease();
    this.publisher?.handle.close();
    this.publisher = null;
  }

  private publisherFor(topic: string, messageType: string): RosPublisher {
    if (this.publisher?.topic !== topic || this.publisher.messageType !== messageType) {
      this.publisher?.handle.close();
      this.publisher = { topic, messageType, handle: this.client.createPublisher(topic, messageType) };
    }
    return this.publisher.handle;
  }
}
