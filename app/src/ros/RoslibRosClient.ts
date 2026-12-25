import * as ROSLIB from 'roslib';
import { fromParameterValue, toParameterValue, type RosParameterValue } from './parameters';
import {
  ActionConnectionLostError,
  ServiceConnectionLostError,
  type ActionGoal,
  type ActionOutcome,
  type ActionStatus,
  type ParameterValue,
  type RosClient,
  type RosConnectionState,
  type RosPublisher,
  type SubscribeOptions,
} from './types';

interface RosLike {
  connect(url: string): Promise<void>;
  close(): void;
  on(event: string, callback: (event: unknown) => void): void;
  off(event: string, callback: (event: unknown) => void): void;
  /** Sends a raw rosbridge message, once connected. */
  callOnConnection(message: Record<string, unknown>): void;
}

/** action_msgs/GoalStatus values a finished goal can have. */
const FINAL_STATUS: Record<number, ActionStatus> = { 4: 'succeeded', 5: 'canceled', 6: 'aborted' };

/** rosbridge's answers to send_action_goal. */
type ActionMessage =
  | { op: 'action_feedback'; values: unknown }
  | { op: 'action_result'; values: unknown; status: number; result: boolean };

interface TopicLike {
  subscribe(callback: (message: unknown) => void): void;
  unsubscribe(callback?: (message: unknown) => void): void;
  /** Advertises on first use. */
  publish(message: unknown): void;
  unadvertise(): void;
}

interface ServiceLike {
  callService(request: unknown, callback: (response: unknown) => void, failed?: (error: unknown) => void): void;
}

/** The subset of the roslib module this adapter relies on; injectable for tests. */
export interface RoslibLike {
  Ros: new (options: Record<string, unknown>) => RosLike;
  Topic: new (options: { ros: RosLike; name: string; messageType: string }) => TopicLike;
  Service: new (options: { ros: RosLike; name: string; serviceType: string }) => ServiceLike;
}

interface SetParametersResponse {
  results: { successful: boolean; reason: string }[];
}

interface GetParametersResponse {
  values: RosParameterValue[];
}

/** RosClient backed by roslibjs talking to rosbridge_server. */
export class RoslibRosClient implements RosClient {
  private readonly ros: RosLike;
  private state: RosConnectionState = 'disconnected';
  private readonly listeners = new Set<(state: RosConnectionState) => void>();
  private latchedCount = 0;
  /** roslib's connect, while it is still making the socket. */
  private opening: Promise<void> | null = null;
  /** Whether close was called after the last connect. */
  private closing = false;

  constructor(private readonly lib: RoslibLike = ROSLIB as unknown as RoslibLike) {
    // One Ros instance is reused across reconnects; roslib topics re-subscribe on reconnection.
    this.ros = new lib.Ros({});
    this.ros.on('connection', () => this.setState('connected'));
    this.ros.on('close', () => this.setState('disconnected'));
    this.ros.on('error', () => this.setState('disconnected'));
  }

  /**
   * roslib's connect is async and only checks for a socket once it has made one, so a second
   * call before the first finishes makes a second socket: roslib then reports the first one open
   * and sends on the second, still connecting, which throws. React's StrictMode connects, closes
   * and connects again at once in development, so calls made while a socket is being made are
   * folded into that one.
   */
  connect(url: string): void {
    this.setState('connecting');
    this.closing = false;
    if (this.opening) return;
    this.opening = this.ros
      .connect(url)
      .then(() => {
        // close() came before roslib had a socket to close.
        if (this.closing) this.ros.close();
      })
      // Failures are also reported through the 'error'/'close' events; this just avoids an unhandled rejection.
      .catch(() => this.setState('disconnected'))
      .finally(() => {
        this.opening = null;
      });
  }

  close(): void {
    this.closing = true;
    this.ros.close();
  }

  getConnectionState(): RosConnectionState {
    return this.state;
  }

  onConnectionChange(listener: (state: RosConnectionState) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  subscribe<T>(topic: string, messageType: string, callback: (message: T) => void, options?: SubscribeOptions): () => void {
    if (options?.latched) return this.subscribeLatched(topic, messageType, callback);
    const handle = new this.lib.Topic({ ros: this.ros, name: topic, messageType });
    const handler = (message: unknown) => callback(message as T);
    handle.subscribe(handler);
    return () => handle.unsubscribe(handler);
  }

  /**
   * roslib's Topic cannot ask for a QoS, so this speaks rosbridge's subscribe op itself, with
   * transient local durability. rosbridge forgets subscriptions with the connection: each new
   * connection subscribes again.
   */
  private subscribeLatched<T>(topic: string, messageType: string, callback: (message: T) => void): () => void {
    const id = `subscribe:${topic}:latched:${++this.latchedCount}`;
    const request = {
      op: 'subscribe',
      id,
      topic,
      type: messageType,
      qos: { durability: 'transient_local', reliability: 'reliable' },
    };
    const onMessage = (event: unknown) => {
      const message = event as { op?: string; msg?: unknown };
      if (message.op === 'publish') callback(message.msg as T);
    };
    const send = () => this.ros.callOnConnection(request);
    this.ros.on(topic, onMessage);
    this.ros.on('connection', send);
    if (this.state === 'connected') send();
    return () => {
      this.ros.off(topic, onMessage);
      this.ros.off('connection', send);
      if (this.state === 'connected') this.ros.callOnConnection({ op: 'unsubscribe', id, topic });
    };
  }

  createPublisher(topic: string, messageType: string): RosPublisher {
    const handle = new this.lib.Topic({ ros: this.ros, name: topic, messageType });
    let open = true;
    return {
      publish: (message) => {
        if (open) handle.publish(message);
      },
      close: () => {
        if (!open) return;
        open = false;
        handle.unadvertise();
      },
    };
  }

  async setParameter(node: string, name: string, value: ParameterValue): Promise<void> {
    const response = await this.callService<SetParametersResponse>(
      nodeService(node, 'set_parameters'),
      'rcl_interfaces/srv/SetParameters',
      { parameters: [{ name, value: toParameterValue(value) }] },
    );
    const result = response.results[0];
    if (!result?.successful) {
      throw new Error(`Failed to set ${name}: ${result?.reason || 'rejected'}`);
    }
  }

  async getParameter(node: string, name: string): Promise<ParameterValue | undefined> {
    const response = await this.callService<GetParametersResponse>(
      nodeService(node, 'get_parameters'),
      'rcl_interfaces/srv/GetParameters',
      { names: [name] },
    );
    return fromParameterValue(response.values[0]);
  }

  callService<T>(name: string, serviceType: string, request: Record<string, unknown>): Promise<T> {
    const handle = new this.lib.Service({ ros: this.ros, name, serviceType });
    return new Promise<T>((resolve, reject) => {
      const unwatch = this.onceConnectionLost(() => reject(new ServiceConnectionLostError(name)));
      handle.callService(
        request,
        (response) => {
          unwatch();
          resolve(response as T);
        },
        (error) => {
          unwatch();
          reject(new Error(`${name} failed: ${String(error)}`));
        },
      );
    });
  }

  /**
   * Calls `lost` once when the connection ends, and returns how to stop waiting for that. The Ros
   * is reused after a reconnect, where the answer to what was asked before never comes. A new
   * connect can also end the connection with no close or error from roslib, so the client's own
   * state counts too; what was asked while not connected yet is kept while the connection is made.
   */
  private onceConnectionLost(lost: () => void): () => void {
    const end = () => {
      unwatch();
      lost();
    };
    let last = this.state;
    const unwatchState = this.onConnectionChange((state) => {
      const was = last;
      last = state;
      if (was === 'connected') end();
    });
    const unwatch = () => {
      this.ros.off('close', end);
      this.ros.off('error', end);
      unwatchState();
    };
    this.ros.on('close', end);
    this.ros.on('error', end);
    return unwatch;
  }

  /**
   * Speaks rosbridge's action protocol directly: roslib's Action reports a cancelled or aborted
   * goal only as an error text, and the GUI wants to show which it was, with the result.
   */
  sendActionGoal<TFeedback, TResult>(
    action: string,
    actionType: string,
    goal: Record<string, unknown>,
    onFeedback: (feedback: TFeedback) => void,
  ): ActionGoal<TResult> {
    const id = `send_action_goal:${action}:${++this.goals}`;
    let ended = false;
    const outcome = new Promise<ActionOutcome<TResult>>((resolve, reject) => {
      const end = () => {
        ended = true;
        this.ros.off(id, handler);
        unwatch();
      };
      const handler = (event: unknown) => {
        const message = event as ActionMessage;
        if (message.op === 'action_feedback') {
          onFeedback(message.values as TFeedback);
          return;
        }
        if (message.op !== 'action_result') return;
        end();
        const status = FINAL_STATUS[message.status];
        if (message.result && status) resolve({ status, result: message.values as TResult });
        else reject(new Error(`${action} failed: ${describeFailure(message.values)}`));
      };
      const unwatch = this.onceConnectionLost(() => {
        end();
        reject(new ActionConnectionLostError(action));
      });
      this.ros.on(id, handler);
    });
    this.ros.callOnConnection({ op: 'send_action_goal', id, action, action_type: actionType, args: goal, feedback: true });
    return {
      outcome,
      cancel: () => {
        if (!ended) this.ros.callOnConnection({ op: 'cancel_action_goal', id, action });
      },
    };
  }

  private goals = 0;

  private setState(next: RosConnectionState): void {
    if (next === this.state) return;
    this.state = next;
    for (const listener of this.listeners) listener(next);
  }
}

const describeFailure = (values: unknown) => (typeof values === 'string' ? values : JSON.stringify(values));

/** '/sensors/front' or 'sensors/front' + 'set_parameters' -> '/sensors/front/set_parameters'. */
function nodeService(node: string, service: string): string {
  return `/${node.replace(/^\/+/, '')}/${service}`;
}
