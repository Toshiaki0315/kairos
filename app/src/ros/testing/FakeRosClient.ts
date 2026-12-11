import { vi, type Mock } from 'vitest';
import {
  ActionConnectionLostError,
  type ActionGoal,
  type ActionOutcome,
  type ParameterValue,
  type RosClient,
  type RosConnectionState,
  type RosPublisher,
  type SubscribeOptions,
} from '../types';

/** In-memory RosClient for unit tests. */
export class FakeRosClient implements RosClient {
  state: RosConnectionState = 'disconnected';
  readonly params = new Map<string, ParameterValue>();
  readonly subscriptions = new Map<string, Set<(message: unknown) => void>>();
  private readonly listeners = new Set<(state: RosConnectionState) => void>();
  /** When set, setParameter rejects with this message. */
  failSetParameterWith: string | null = null;

  connect = vi.fn((_url: string) => this.setState('connecting'));
  close = vi.fn(() => this.setState('disconnected'));

  setParameter = vi.fn(async (node: string, name: string, value: ParameterValue) => {
    if (this.failSetParameterWith) throw new Error(this.failSetParameterWith);
    this.params.set(`${node}:${name}`, value);
  });

  getParameter = vi.fn(async (node: string, name: string) => this.params.get(`${node}:${name}`));

  /** Service handlers by full service name; a handler may throw to simulate a failed call. */
  readonly services = new Map<string, (request: Record<string, unknown>) => unknown>();

  // vi.fn() drops the generic signature, so the mock is typed as both.
  callService: RosClient['callService'] & Mock = vi.fn(
    async (service: string, _serviceType: string, request: Record<string, unknown>) => {
      const handler = this.services.get(service);
      if (!handler) throw new Error(`${service} failed: no handler in FakeRosClient`);
      return handler(request);
    },
  ) as RosClient['callService'] & Mock;

  /** Every goal sent through sendActionGoal, in order; the test plays the action server. */
  readonly goals: {
    action: string;
    actionType: string;
    goal: Record<string, unknown>;
    feedback: (values: unknown) => void;
    finish: (outcome: ActionOutcome<unknown>) => void;
    fail: (reason: string) => void;
    /** Ends the goal as the client does when the connection ends before the result. */
    loseConnection: () => void;
    cancelRequested: boolean;
  }[] = [];

  sendActionGoal<TFeedback, TResult>(
    action: string,
    actionType: string,
    goal: Record<string, unknown>,
    onFeedback: (feedback: TFeedback) => void,
  ): ActionGoal<TResult> {
    let finish!: (outcome: ActionOutcome<unknown>) => void;
    let fail!: (reason: string) => void;
    let loseConnection!: () => void;
    const outcome = new Promise<ActionOutcome<TResult>>((resolve, reject) => {
      finish = (value) => resolve(value as ActionOutcome<TResult>);
      fail = (reason) => reject(new Error(`${action} failed: ${reason}`));
      loseConnection = () => reject(new ActionConnectionLostError(action));
    });
    const sent = {
      action,
      actionType,
      goal,
      feedback: (values: unknown) => onFeedback(values as TFeedback),
      finish,
      fail,
      loseConnection,
      cancelRequested: false,
    };
    this.goals.push(sent);
    return { outcome, cancel: () => void (sent.cancelRequested = true) };
  }

  /** Every message published through createPublisher, in order. */
  readonly published: { topic: string; messageType: string; message: unknown }[] = [];
  /** Topics with a publisher that has not been closed yet. */
  readonly openPublishers = new Set<string>();

  createPublisher = vi.fn((topic: string, messageType: string): RosPublisher => {
    let open = true;
    this.openPublishers.add(topic);
    return {
      publish: (message) => {
        if (open) this.published.push({ topic, messageType, message });
      },
      close: () => {
        open = false;
        this.openPublishers.delete(topic);
      },
    };
  });

  getConnectionState(): RosConnectionState {
    return this.state;
  }

  onConnectionChange(listener: (state: RosConnectionState) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Topics subscribed with { latched: true }. */
  readonly latchedTopics = new Set<string>();

  subscribe<T>(topic: string, _messageType: string, callback: (message: T) => void, options?: SubscribeOptions): () => void {
    if (options?.latched) this.latchedTopics.add(topic);
    const set = this.subscriptions.get(topic) ?? new Set();
    const handler = callback as (message: unknown) => void;
    set.add(handler);
    this.subscriptions.set(topic, set);
    return () => {
      set.delete(handler);
    };
  }

  /** Test helper: deliver a message to subscribers of a topic. */
  emit(topic: string, message: unknown): void {
    for (const cb of this.subscriptions.get(topic) ?? []) cb(message);
  }

  subscriberCount(topic: string): number {
    return this.subscriptions.get(topic)?.size ?? 0;
  }

  setState(next: RosConnectionState): void {
    this.state = next;
    for (const listener of this.listeners) listener(next);
  }
}
