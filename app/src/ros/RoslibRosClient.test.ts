import { describe, it, expect, vi } from 'vitest';
import { RoslibRosClient, type RoslibLike } from './RoslibRosClient';
import type { RosConnectionState } from './types';

/** Minimal stand-ins for the roslib classes the adapter uses. */
function createFakeRoslib() {
  const rosInstances: FakeRos[] = [];
  const topics: FakeTopic[] = [];
  const services: FakeService[] = [];

  class FakeRos {
    handlers = new Map<string, ((e: unknown) => void)[]>();
    connect = vi.fn(() => Promise.resolve());
    close = vi.fn();
    constructor() {
      rosInstances.push(this);
    }
    on(event: string, cb: (e: unknown) => void) {
      this.handlers.set(event, [...(this.handlers.get(event) ?? []), cb]);
    }
    emit(event: string, payload?: unknown) {
      for (const cb of this.handlers.get(event) ?? []) cb(payload);
    }
  }

  class FakeTopic {
    subscribe = vi.fn();
    unsubscribe = vi.fn();
    publish = vi.fn();
    unadvertise = vi.fn();
    constructor(public options: { ros: FakeRos; name: string; messageType: string }) {
      topics.push(this);
    }
  }

  class FakeService {
    callService = vi.fn();
    constructor(public options: { ros: FakeRos; name: string; serviceType: string }) {
      services.push(this);
    }
    /** Resolve the most recent call with the given response. */
    respond(response: unknown) {
      const [, callback] = this.callService.mock.calls.at(-1)!;
      callback(response);
    }
    fail(error: string) {
      const [, , failed] = this.callService.mock.calls.at(-1)!;
      failed(error);
    }
    lastRequest() {
      return this.callService.mock.calls.at(-1)![0];
    }
  }

  const lib = {
    Ros: FakeRos,
    Topic: FakeTopic,
    Service: FakeService,
  } as unknown as RoslibLike;

  return { lib, rosInstances, topics, services };
}

describe('RoslibRosClient', () => {
  it('connects to the given url and reports connection state changes', () => {
    const fake = createFakeRoslib();
    const client = new RoslibRosClient(fake.lib);
    const states: RosConnectionState[] = [];
    client.onConnectionChange((s) => states.push(s));

    client.connect('ws://localhost:9090');
    const ros = fake.rosInstances[0];
    expect(ros.connect).toHaveBeenCalledWith('ws://localhost:9090');

    ros.emit('connection');
    ros.emit('error', new Error('lost'));
    ros.emit('close');

    expect(states).toEqual(['connecting', 'connected', 'disconnected']);
    expect(client.getConnectionState()).toBe('disconnected');
  });

  it('treats a rejected connect as disconnected instead of an unhandled rejection', async () => {
    const fake = createFakeRoslib();
    const client = new RoslibRosClient(fake.lib);
    fake.rosInstances[0].connect.mockReturnValueOnce(Promise.reject(new Error('refused')));

    client.connect('ws://localhost:9090');
    await new Promise((r) => setTimeout(r, 0));

    expect(client.getConnectionState()).toBe('disconnected');
  });

  it('closes the underlying connection', () => {
    const fake = createFakeRoslib();
    const client = new RoslibRosClient(fake.lib);
    client.connect('ws://localhost:9090');

    client.close();

    expect(fake.rosInstances[0].close).toHaveBeenCalled();
  });

  it('subscribes to a topic and unsubscribes only its own callback', () => {
    const fake = createFakeRoslib();
    const client = new RoslibRosClient(fake.lib);
    const callback = vi.fn();

    const unsubscribe = client.subscribe('/sensor/distance', 'std_msgs/msg/Float32', callback);
    const topic = fake.topics[0];

    expect(topic.options).toMatchObject({ name: '/sensor/distance', messageType: 'std_msgs/msg/Float32' });
    const handler = topic.subscribe.mock.calls[0][0];
    handler({ data: 25 });
    expect(callback).toHaveBeenCalledWith({ data: 25 });

    unsubscribe();
    expect(topic.unsubscribe).toHaveBeenCalledWith(handler);
  });

  it('sets a parameter through the node set_parameters service', async () => {
    const fake = createFakeRoslib();
    const client = new RoslibRosClient(fake.lib);

    const pending = client.setParameter('virtual_distance_sensor', 'distance', 42);
    const service = fake.services[0];

    expect(service.options).toMatchObject({
      name: '/virtual_distance_sensor/set_parameters',
      serviceType: 'rcl_interfaces/srv/SetParameters',
    });
    expect(service.lastRequest()).toEqual({
      parameters: [{ name: 'distance', value: { type: 3, double_value: 42 } }],
    });
    service.respond({ results: [{ successful: true, reason: '' }] });
    await expect(pending).resolves.toBeUndefined();
  });

  it('rejects with the reason when the node refuses the parameter', async () => {
    const fake = createFakeRoslib();
    const client = new RoslibRosClient(fake.lib);

    const pending = client.setParameter('/virtual_distance_sensor', 'distance', 150);
    expect(fake.services[0].options.name).toBe('/virtual_distance_sensor/set_parameters');
    fake.services[0].respond({ results: [{ successful: false, reason: 'out of range' }] });

    await expect(pending).rejects.toThrow(/out of range/);
  });

  it('rejects when the service call fails', async () => {
    const fake = createFakeRoslib();
    const client = new RoslibRosClient(fake.lib);

    const pending = client.setParameter('safety_controller', 'enabled', false);
    fake.services[0].fail('service unavailable');

    await expect(pending).rejects.toThrow(/service unavailable/);
  });

  it('reads a parameter through the node get_parameters service', async () => {
    const fake = createFakeRoslib();
    const client = new RoslibRosClient(fake.lib);

    const pending = client.getParameter('safety_controller', 'enabled');
    const service = fake.services[0];

    expect(service.options).toMatchObject({
      name: '/safety_controller/get_parameters',
      serviceType: 'rcl_interfaces/srv/GetParameters',
    });
    expect(service.lastRequest()).toEqual({ names: ['enabled'] });
    service.respond({ values: [{ type: 1, bool_value: false }] });
    await expect(pending).resolves.toBe(false);
  });

  it('calls any service by name and resolves with its response', async () => {
    const fake = createFakeRoslib();
    const client = new RoslibRosClient(fake.lib);

    const pending = client.callService('/device_manager/add_device', 'kairos_interfaces/srv/AddDevice', {
      kind: 'sensor',
      name: 'rear',
    });
    const service = fake.services[0];

    expect(service.options).toMatchObject({
      name: '/device_manager/add_device',
      serviceType: 'kairos_interfaces/srv/AddDevice',
    });
    expect(service.lastRequest()).toEqual({ kind: 'sensor', name: 'rear' });
    service.respond({ success: true, message: 'ok' });
    await expect(pending).resolves.toEqual({ success: true, message: 'ok' });
  });

  it('rejects with the service name when a call fails', async () => {
    const fake = createFakeRoslib();
    const client = new RoslibRosClient(fake.lib);

    const pending = client.callService('/rosapi/nodes', 'rosapi_msgs/srv/Nodes', {});
    fake.services[0].fail('timeout');

    await expect(pending).rejects.toThrow('/rosapi/nodes failed: timeout');
  });

  it('creates a publisher that publishes on its topic and unadvertises when closed', () => {
    const fake = createFakeRoslib();
    const client = new RoslibRosClient(fake.lib);

    const publisher = client.createPublisher('/motors/main/cmd_vel', 'geometry_msgs/msg/Twist');
    const topic = fake.topics[0];
    expect(topic.options).toMatchObject({ name: '/motors/main/cmd_vel', messageType: 'geometry_msgs/msg/Twist' });

    publisher.publish({ linear: { x: 0.5 } });
    publisher.publish({ linear: { x: 0 } });
    expect(topic.publish.mock.calls).toEqual([[{ linear: { x: 0.5 } }], [{ linear: { x: 0 } }]]);

    publisher.close();
    publisher.close();
    expect(topic.unadvertise).toHaveBeenCalledTimes(1);
    publisher.publish({ linear: { x: 1 } });
    expect(topic.publish).toHaveBeenCalledTimes(2);
  });

  it('sets string and string array parameters with their ROS types', async () => {
    const fake = createFakeRoslib();
    const client = new RoslibRosClient(fake.lib);

    const pending = client.setParameter('/safety_controller', 'extra_sensor_topics', ['/a', '/b']);
    expect(fake.services[0].lastRequest()).toEqual({
      parameters: [{ name: 'extra_sensor_topics', value: { type: 9, string_array_value: ['/a', '/b'] } }],
    });
    fake.services[0].respond({ results: [{ successful: true, reason: '' }] });
    await pending;
  });
});
