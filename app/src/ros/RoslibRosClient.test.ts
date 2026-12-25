import { describe, it, expect, vi } from 'vitest';
import { RoslibRosClient, type RoslibLike } from './RoslibRosClient';
import { ServiceConnectionLostError, type RosConnectionState } from './types';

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
    sent: Record<string, unknown>[] = [];
    callOnConnection = vi.fn((message: Record<string, unknown>) => void this.sent.push(message));
    on(event: string, cb: (e: unknown) => void) {
      this.handlers.set(event, [...(this.handlers.get(event) ?? []), cb]);
    }
    off(event: string, cb: (e: unknown) => void) {
      this.handlers.set(event, (this.handlers.get(event) ?? []).filter((h) => h !== cb));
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

  it('does not open a second socket while the first is still being opened (React StrictMode connects twice)', async () => {
    const fake = createFakeRoslib();
    const client = new RoslibRosClient(fake.lib);
    const ros = fake.rosInstances[0];
    let opened!: () => void;
    ros.connect.mockReturnValueOnce(new Promise<void>((resolve) => (opened = resolve)));

    // roslib's connect is async: called again before the first finishes, it would make a second
    // socket and send on it while only the first is open.
    client.connect('ws://localhost:9090');
    client.close();
    client.connect('ws://localhost:9090');
    expect(ros.connect).toHaveBeenCalledTimes(1);

    opened();
    await new Promise((resolve) => setTimeout(resolve, 0));
    // Connected again before the socket existed: it is kept (the only close is the one that found no socket).
    expect(ros.close).toHaveBeenCalledTimes(1);
    ros.emit('connection');
    expect(client.getConnectionState()).toBe('connected');
  });

  it('closes a socket that was still being opened when close was called', async () => {
    const fake = createFakeRoslib();
    const client = new RoslibRosClient(fake.lib);
    const ros = fake.rosInstances[0];
    let opened!: () => void;
    ros.connect.mockReturnValueOnce(new Promise<void>((resolve) => (opened = resolve)));

    client.connect('ws://localhost:9090');
    client.close();
    expect(ros.close).toHaveBeenCalledTimes(1);

    opened();
    await new Promise((resolve) => setTimeout(resolve, 0));
    // roslib had no socket to close the first time; now it has one, which nobody wants.
    expect(ros.close).toHaveBeenCalledTimes(2);

    // A later connect opens a new socket.
    client.connect('ws://localhost:9090');
    expect(ros.connect).toHaveBeenCalledTimes(2);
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

  it('subscribes for latched messages itself, asking rosbridge for transient local, and again after a reconnect', () => {
    const fake = createFakeRoslib();
    const client = new RoslibRosClient(fake.lib);
    const ros = fake.rosInstances[0];
    client.connect('ws://localhost:9090');
    ros.emit('connection');
    const callback = vi.fn();

    const unsubscribe = client.subscribe('/tf_static', 'tf2_msgs/msg/TFMessage', callback, { latched: true });

    // roslib's Topic cannot pass a QoS, so no Topic is made: the request goes to rosbridge as it is.
    expect(fake.topics).toHaveLength(0);
    const request = ros.sent.at(-1)!;
    expect(request).toMatchObject({
      op: 'subscribe',
      topic: '/tf_static',
      type: 'tf2_msgs/msg/TFMessage',
      qos: { durability: 'transient_local', reliability: 'reliable' },
    });

    ros.emit('/tf_static', { op: 'publish', topic: '/tf_static', msg: { transforms: [] } });
    expect(callback).toHaveBeenCalledWith({ transforms: [] });

    // rosbridge forgets subscriptions with the connection: subscribe again once it is back.
    ros.emit('close');
    ros.emit('connection');
    expect(ros.sent.filter((m) => m.op === 'subscribe')).toHaveLength(2);

    unsubscribe();
    expect(ros.sent.at(-1)).toEqual({ op: 'unsubscribe', id: request.id, topic: '/tf_static' });
    ros.emit('/tf_static', { op: 'publish', topic: '/tf_static', msg: { transforms: [] } });
    ros.emit('connection');
    expect(callback).toHaveBeenCalledTimes(1);
    expect(ros.sent.filter((m) => m.op === 'subscribe')).toHaveLength(2);
  });

  it('sends a latched subscription only once connected', () => {
    const fake = createFakeRoslib();
    const client = new RoslibRosClient(fake.lib);
    const ros = fake.rosInstances[0];

    client.subscribe('/tf_static', 'tf2_msgs/msg/TFMessage', vi.fn(), { latched: true });
    expect(ros.sent).toHaveLength(0);

    ros.emit('connection');
    expect(ros.sent.filter((m) => m.op === 'subscribe')).toHaveLength(1);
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

  describe('a service call whose connection ends before the answer', () => {
    function call() {
      const fake = createFakeRoslib();
      const client = new RoslibRosClient(fake.lib);
      const ros = fake.rosInstances[0];
      ros.emit('connection');
      const answer = client.callService('/device_manager/list_devices', 'kairos_interfaces/srv/ListDevices', {});
      return { client, ros, service: fake.services[0], answer };
    }
    const listeners = (client: RoslibRosClient) => (client as unknown as { listeners: Set<unknown> }).listeners.size;

    it.each(['close', 'error'])('rejects (%s), since the answer never comes on a new connection', async (event) => {
      const { client, ros, answer } = call();

      ros.emit(event);

      await expect(answer).rejects.toBeInstanceOf(ServiceConnectionLostError);
      await expect(answer).rejects.toThrow('/device_manager/list_devices failed: the connection ended before the answer');
      expect(ros.handlers.get('close')).toHaveLength(1);
      expect(ros.handlers.get('error')).toHaveLength(1);
      expect(listeners(client)).toBe(0);
    });

    it('rejects when the client connects again without a close event', async () => {
      const { client, answer } = call();

      client.connect('ws://localhost:9090');

      await expect(answer).rejects.toBeInstanceOf(ServiceConnectionLostError);
    });

    it('rejects reading and setting a parameter too', async () => {
      const { client, ros, answer } = call();
      const read = client.getParameter('/world', 'pillars');
      const set = client.setParameter('/world', 'pillars', []);

      ros.emit('close');

      for (const pending of [answer, read, set]) await expect(pending).rejects.toBeInstanceOf(ServiceConnectionLostError);
    });

    it.each(['respond', 'fail'] as const)('watches the connection no longer once the call has ended (%s)', async (end) => {
      const { client, ros, service, answer } = call();

      service[end]('done');
      await answer.catch(() => {});

      expect(ros.handlers.get('close')).toHaveLength(1);
      expect(ros.handlers.get('error')).toHaveLength(1);
      expect(listeners(client)).toBe(0);
    });

    it('keeps a call made before the connection while it is being made', async () => {
      const fake = createFakeRoslib();
      const client = new RoslibRosClient(fake.lib);
      const answer = client.callService('/world/reset', 'std_srvs/srv/Trigger', {});

      client.connect('ws://localhost:9090');
      fake.rosInstances[0].emit('connection');
      fake.services[0].respond({ success: true });

      await expect(answer).resolves.toEqual({ success: true });
    });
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

  describe('actions', () => {
    const ACTION = '/servos/arm/move';
    const TYPE = 'kairos_interfaces/action/MoveServo';

    function send() {
      const fake = createFakeRoslib();
      const client = new RoslibRosClient(fake.lib);
      const ros = fake.rosInstances[0];
      const feedback: unknown[] = [];
      const goal = client.sendActionGoal<{ angle: number }, { angle: number }>(
        ACTION,
        TYPE,
        { angle: 30, speed: 0 },
        (f) => feedback.push(f),
      );
      const id = ros.sent[0].id as string;
      return { client, ros, goal, feedback, id };
    }

    it('sends the goal and asks for feedback', () => {
      const { ros, id } = send();

      expect(ros.sent).toEqual([
        { op: 'send_action_goal', id, action: ACTION, action_type: TYPE, args: { angle: 30, speed: 0 }, feedback: true },
      ]);
    });

    it('gives every goal an id of its own', () => {
      const fake = createFakeRoslib();
      const client = new RoslibRosClient(fake.lib);
      client.sendActionGoal(ACTION, TYPE, {}, () => {});
      client.sendActionGoal(ACTION, TYPE, {}, () => {});

      const [first, second] = fake.rosInstances[0].sent;
      expect(first.id).not.toBe(second.id);
    });

    it('passes on feedback, then resolves with the result of a goal that succeeded', async () => {
      const { ros, goal, feedback, id } = send();

      ros.emit(id, { op: 'action_feedback', id, action: ACTION, values: { angle: 60, remaining: 30 } });
      ros.emit(id, { op: 'action_result', id, action: ACTION, values: { angle: 30 }, status: 4, result: true });

      expect(feedback).toEqual([{ angle: 60, remaining: 30 }]);
      await expect(goal.outcome).resolves.toEqual({ status: 'succeeded', result: { angle: 30 } });
      // Nothing listens for this goal any more.
      expect(ros.handlers.get(id)).toEqual([]);
    });

    it.each([
      [5, 'canceled'],
      [6, 'aborted'],
    ])('resolves with status %i as %s, keeping the result', async (status, name) => {
      const { ros, goal, id } = send();

      ros.emit(id, { op: 'action_result', id, action: ACTION, values: { angle: 95 }, status, result: true });

      await expect(goal.outcome).resolves.toEqual({ status: name, result: { angle: 95 } });
    });

    it('rejects when the goal was not carried out at all, with the reason', async () => {
      const { ros, goal, id } = send();

      ros.emit(id, { op: 'action_result', id, action: ACTION, values: 'Action goal was rejected', status: 0, result: false });

      await expect(goal.outcome).rejects.toThrow('/servos/arm/move failed: Action goal was rejected');
    });

    it.each(['close', 'error'])(
      'stops listening and rejects when the connection ends (%s) before the result',
      async (event) => {
        // The same Ros is reused after a reconnect, and the result of this goal will never come.
        const { ros, goal, id } = send();

        ros.emit(event);

        await expect(goal.outcome).rejects.toThrow('/servos/arm/move failed: the connection ended before the result');
        expect(ros.handlers.get(id)).toEqual([]);
        expect(ros.handlers.get('close')).toHaveLength(1);
        expect(ros.handlers.get('error')).toHaveLength(1);
      },
    );

    it('stops listening and rejects when the client stops being connected without a close event', async () => {
      // The workbench gives up on the goal as soon as the client is not connected: connecting
      // again comes with no close or error from roslib, and the result's listener must go too.
      const fake = createFakeRoslib();
      const client = new RoslibRosClient(fake.lib);
      const ros = fake.rosInstances[0];
      ros.emit('connection');
      const goal = client.sendActionGoal(ACTION, TYPE, {}, () => {});
      const id = ros.sent[0].id as string;

      client.connect('ws://localhost:9090');

      await expect(goal.outcome).rejects.toThrow('/servos/arm/move failed: the connection ended before the result');
      expect(ros.handlers.get(id)).toEqual([]);
      expect(ros.handlers.get('close')).toHaveLength(1);
      expect(ros.handlers.get('error')).toHaveLength(1);
    });

    it('keeps a goal sent before the connection was made while it is being made', async () => {
      const { client, ros, goal, id } = send();

      client.connect('ws://localhost:9090');
      ros.emit('connection');
      ros.emit(id, { op: 'action_result', id, action: ACTION, values: { angle: 30 }, status: 4, result: true });

      await expect(goal.outcome).resolves.toEqual({ status: 'succeeded', result: { angle: 30 } });
    });

    it('stops watching the client\'s state once the goal has ended', async () => {
      const fake = createFakeRoslib();
      const client = new RoslibRosClient(fake.lib);
      const ros = fake.rosInstances[0];
      const states: RosConnectionState[] = [];
      client.onConnectionChange((s) => states.push(s));
      ros.emit('connection');
      const goal = client.sendActionGoal(ACTION, TYPE, {}, () => {});
      const id = ros.sent[0].id as string;
      ros.emit(id, { op: 'action_result', id, action: ACTION, values: {}, status: 4, result: true });
      await goal.outcome;

      // Only the listener this test added is left on the client.
      expect((client as unknown as { listeners: Set<unknown> }).listeners.size).toBe(1);
    });

    it('stops watching the connection once the result has come', async () => {
      const { ros, goal, id } = send();

      ros.emit(id, { op: 'action_result', id, action: ACTION, values: { angle: 30 }, status: 4, result: true });
      await goal.outcome;

      // Only the client's own connection listeners are left.
      expect(ros.handlers.get('close')).toHaveLength(1);
      expect(ros.handlers.get('error')).toHaveLength(1);
    });

    it('does not ask to cancel a goal whose connection ended', async () => {
      const { ros, goal } = send();
      ros.emit('close');
      await goal.outcome.catch(() => {});

      goal.cancel();

      expect(ros.sent).toHaveLength(1);
    });

    it('asks rosbridge to cancel the goal', () => {
      const { ros, goal, id } = send();

      goal.cancel();

      expect(ros.sent[1]).toEqual({ op: 'cancel_action_goal', id, action: ACTION });
    });

    it('does not ask to cancel a goal that has ended', async () => {
      const { ros, goal, id } = send();
      ros.emit(id, { op: 'action_result', id, action: ACTION, values: { angle: 30 }, status: 4, result: true });
      await goal.outcome;

      goal.cancel();

      expect(ros.sent).toHaveLength(1);
    });
  });
});
