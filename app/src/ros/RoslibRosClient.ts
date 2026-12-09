import * as ROSLIB from 'roslib';
import { fromParameterValue, toParameterValue, type RosParameterValue } from './parameters';
import type { ParameterValue, RosClient, RosConnectionState, RosPublisher } from './types';

interface RosLike {
  connect(url: string): Promise<void>;
  close(): void;
  on(event: string, callback: (event: unknown) => void): void;
}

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

  constructor(private readonly lib: RoslibLike = ROSLIB as unknown as RoslibLike) {
    // One Ros instance is reused across reconnects; roslib topics re-subscribe on reconnection.
    this.ros = new lib.Ros({});
    this.ros.on('connection', () => this.setState('connected'));
    this.ros.on('close', () => this.setState('disconnected'));
    this.ros.on('error', () => this.setState('disconnected'));
  }

  connect(url: string): void {
    this.setState('connecting');
    // Failures are also reported through the 'error'/'close' events; this just avoids an unhandled rejection.
    this.ros.connect(url).catch(() => this.setState('disconnected'));
  }

  close(): void {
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

  subscribe<T>(topic: string, messageType: string, callback: (message: T) => void): () => void {
    const handle = new this.lib.Topic({ ros: this.ros, name: topic, messageType });
    const handler = (message: unknown) => callback(message as T);
    handle.subscribe(handler);
    return () => handle.unsubscribe(handler);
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
      handle.callService(
        request,
        (response) => resolve(response as T),
        (error) => reject(new Error(`${name} failed: ${String(error)}`)),
      );
    });
  }

  private setState(next: RosConnectionState): void {
    if (next === this.state) return;
    this.state = next;
    for (const listener of this.listeners) listener(next);
  }
}

/** '/sensors/front' or 'sensors/front' + 'set_parameters' -> '/sensors/front/set_parameters'. */
function nodeService(node: string, service: string): string {
  return `/${node.replace(/^\/+/, '')}/${service}`;
}
