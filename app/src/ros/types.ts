export type RosConnectionState = 'disconnected' | 'connecting' | 'connected';

/** ROS 2 parameter values the GUI works with. Numbers are sent as doubles. */
export type ParameterValue = number | boolean | string | string[];

/** A topic the GUI publishes on. close() withdraws the publisher from the graph. */
export interface RosPublisher {
  publish(message: unknown): void;
  close(): void;
}

/** How a goal that an action server accepted came to an end. */
/** A service call that was answered, whatever the answer says. */
export interface ServiceCall {
  service: string;
  request: Record<string, unknown>;
  response: unknown;
}

export type ActionStatus = 'succeeded' | 'canceled' | 'aborted';

export interface ActionOutcome<TResult> {
  status: ActionStatus;
  /** The server's result; a cancelled or aborted goal has one too. */
  result: TResult;
}

/** Why a goal's outcome rejects when the connection ended before its result came. */
export class ActionConnectionLostError extends Error {
  constructor(action: string) {
    super(`${action} failed: the connection ended before the result`);
    this.name = 'ActionConnectionLostError';
  }
}

/** Why a service call rejects when the connection ended before its answer came: it may have been carried out or not. */
export class ServiceConnectionLostError extends Error {
  constructor(readonly service: string) {
    super(`${service} failed: the connection ended before the answer`);
    this.name = 'ServiceConnectionLostError';
  }
}

/** A goal sent to an action server. */
export interface ActionGoal<TResult> {
  /**
   * Resolves when the goal ends. Rejects when it was not carried out at all (rejected, no server),
   * or with ActionConnectionLostError when the connection ended before the result.
   */
  outcome: Promise<ActionOutcome<TResult>>;
  /** Asks the server to stop working on the goal; the outcome then usually ends as 'canceled'. */
  cancel(): void;
}

export interface SubscribeOptions {
  /**
   * Also receive what publishers sent before they were matched with us (transient local), as
   * on /tf_static, where each publisher sends once. Without it, rosbridge decides from the
   * publishers there are when it first subscribes, and one that appears later is missed.
   */
  latched?: boolean;
}

/**
 * Communication layer used by the GUI. Wraps roslibjs so components can be
 * tested with a fake implementation.
 */
export interface RosClient {
  connect(url: string): void;
  close(): void;
  getConnectionState(): RosConnectionState;
  onConnectionChange(listener: (state: RosConnectionState) => void): () => void;
  /** Returns a function that cancels the subscription. */
  subscribe<T>(topic: string, messageType: string, callback: (message: T) => void, options?: SubscribeOptions): () => void;
  /** Publishes through rosbridge, which appears in the graph as /rosbridge_websocket. */
  createPublisher(topic: string, messageType: string): RosPublisher;
  setParameter(node: string, name: string, value: ParameterValue): Promise<void>;
  getParameter(node: string, name: string): Promise<ParameterValue | undefined>;
  /**
   * Calls a ROS service by its full name, e.g. /device_manager/add_device. Rejects with
   * ServiceConnectionLostError when the connection ended before the answer, as do setParameter
   * and getParameter.
   */
  callService<T>(service: string, serviceType: string, request: Record<string, unknown>): Promise<T>;
  /** Sends a goal to an action by its full name, e.g. /servos/arm/move; feedback arrives while it runs. */
  sendActionGoal<TFeedback, TResult>(
    action: string,
    actionType: string,
    goal: Record<string, unknown>,
    onFeedback: (feedback: TFeedback) => void,
  ): ActionGoal<TResult>;
}
