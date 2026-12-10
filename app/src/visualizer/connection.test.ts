import { describe, expect, it } from 'vitest';
import type { RosGraph, RosGraphNode } from '../ros/rosGraph';
import { FakeRosClient } from '../ros/testing/FakeRosClient';
import { onDeviceTopicChanged } from '../ros/wiring';
import { applyConnection, canReceive, canSend, planConnection } from './connection';

const FLOAT32 = 'std_msgs/msg/Float32';
const BOOL = 'std_msgs/msg/Bool';
const TWIST = 'geometry_msgs/msg/Twist';

const device = (name: string, publishing: string[], subscribing: string[]): RosGraphNode => ({
  name,
  kind: 'device',
  publishing,
  subscribing,
});

const graph: RosGraph = {
  nodes: [
    device('/sensors/front', ['/sensors/front/distance'], []),
    device('/switches/door', ['/switches/door/pressed'], []),
    device('/converters/near', ['/converters/near/output'], ['/converters/near/input']),
    device('/leds/desk', [], ['/leds/desk/on']),
    device('/buzzers/bell', [], ['/switches/door/pressed']),
    device('/servos/arm', ['/servos/arm/position'], ['/servos/arm/angle']),
    device('/motors/main', ['/motors/main/speed'], ['/motors/main/cmd_vel']),
    {
      name: '/safety_controller',
      kind: 'controller',
      publishing: ['/motors/main/cmd_vel'],
      subscribing: ['/sensors/front/distance', '/emergency_stop'],
    },
    { name: '/rosbridge_websocket', kind: 'gui', publishing: ['/leds/desk/on'], subscribing: [] },
  ],
  topics: [
    { name: '/sensors/front/distance', type: FLOAT32, publishers: 1 },
    { name: '/switches/door/pressed', type: BOOL, publishers: 1 },
    { name: '/converters/near/input', type: FLOAT32, publishers: 0 },
    { name: '/converters/near/output', type: BOOL, publishers: 1 },
    { name: '/leds/desk/on', type: BOOL, publishers: 1 },
    { name: '/servos/arm/angle', type: FLOAT32, publishers: 0 },
    { name: '/servos/arm/position', type: FLOAT32, publishers: 1 },
    { name: '/motors/main/cmd_vel', type: TWIST, publishers: 1 },
    { name: '/motors/main/speed', type: FLOAT32, publishers: 1 },
    { name: '/emergency_stop', type: BOOL, publishers: 0 },
  ],
  services: [],
  parameterNodes: [],
  actions: [],
  allNodes: [],
};

const topic = (name: string) => `topic:${name}`;
const node = (name: string) => `node:${name}`;

describe('planConnection', () => {
  it('rewires the receiver to the topic the line starts from', () => {
    expect(planConnection(graph, topic('/switches/door/pressed'), node('/leds/desk'))).toEqual({
      ok: true,
      node: '/leds/desk',
      parameter: 'topic',
      topic: '/switches/door/pressed',
    });
  });

  it('takes the only topic a node publishes when the line starts from the node', () => {
    expect(planConnection(graph, node('/sensors/front'), node('/servos/arm'))).toEqual({
      ok: true,
      node: '/servos/arm',
      parameter: 'topic',
      topic: '/sensors/front/distance',
    });
  });

  it.each([
    ['/sensors/front/distance', '/converters/near'],
    ['/converters/near/output', '/buzzers/bell'],
    ['/motors/main/speed', '/servos/arm'],
  ])('accepts %s -> %s, whose message types match', (from, to) => {
    expect(planConnection(graph, topic(from), node(to))).toMatchObject({ ok: true, node: to, topic: from });
  });

  it('refuses a line between message types that do not match, and names both', () => {
    expect(planConnection(graph, topic('/sensors/front/distance'), node('/leds/desk'))).toEqual({
      ok: false,
      reason:
        '型が合いません: /sensors/front/distance は std_msgs/msg/Float32、/leds/desk が受け取るのは std_msgs/msg/Bool です',
    });
    expect(planConnection(graph, topic('/switches/door/pressed'), node('/motors/main'))).toMatchObject({ ok: false });
  });

  it('refuses a line that is already there', () => {
    expect(planConnection(graph, topic('/switches/door/pressed'), node('/buzzers/bell'))).toEqual({
      ok: false,
      reason: '/buzzers/bell はすでに /switches/door/pressed を受け取っています',
    });
  });

  it('refuses to feed a node its own output', () => {
    expect(planConnection(graph, topic('/servos/arm/position'), node('/servos/arm'))).toEqual({
      ok: false,
      reason: '/servos/arm 自身の出力を、その入力にはつなげません',
    });
  });

  it('refuses a line into something that has no input to rewire', () => {
    expect(planConnection(graph, topic('/switches/door/pressed'), node('/sensors/front'))).toEqual({
      ok: false,
      reason: '/sensors/front には、つなぎ変えられる入力がありません',
    });
    expect(planConnection(graph, topic('/switches/door/pressed'), topic('/leds/desk/on'))).toMatchObject({
      ok: false,
    });
  });

  it('points to the card for the safety controller, which takes several inputs', () => {
    expect(planConnection(graph, topic('/sensors/front/distance'), node('/safety_controller'))).toEqual({
      ok: false,
      reason: '安全制御の入力は、Emulator の安全制御カードの「結線変更」で追加してください',
    });
  });

  it('refuses a line from a node that publishes several topics or none', () => {
    expect(planConnection(graph, node('/leds/desk'), node('/buzzers/bell'))).toEqual({
      ok: false,
      reason: '/leds/desk は何も送っていません',
    });
  });

  it('refuses a line from or to something that is not in the graph', () => {
    expect(planConnection(graph, topic('/gone'), node('/leds/desk'))).toMatchObject({ ok: false });
    expect(planConnection(graph, topic('/switches/door/pressed'), node('/leds/gone'))).toMatchObject({ ok: false });
  });
});

describe('applyConnection', () => {
  it('points the receiver at the topic and tells who shows that device', async () => {
    const client = new FakeRosClient();
    const changes: unknown[] = [];
    const stop = onDeviceTopicChanged((change) => changes.push(change));

    const problem = await applyConnection(client, graph, topic('/switches/door/pressed'), node('/leds/desk'));
    stop();

    expect(problem).toBeNull();
    expect(client.setParameter).toHaveBeenCalledWith('/leds/desk', 'topic', '/switches/door/pressed');
    expect(changes).toEqual([{ node: '/leds/desk', parameter: 'topic', topic: '/switches/door/pressed' }]);
  });

  it('changes nothing and gives the reason when the line cannot be drawn', async () => {
    const client = new FakeRosClient();

    const problem = await applyConnection(client, graph, topic('/sensors/front/distance'), node('/leds/desk'));

    expect(problem).toContain('型が合いません');
    expect(client.setParameter).not.toHaveBeenCalled();
  });

  it('gives the reason when the node refuses the change', async () => {
    const client = new FakeRosClient();
    client.failSetParameterWith = 'node is gone';
    const changes: unknown[] = [];
    const stop = onDeviceTopicChanged((change) => changes.push(change));

    const problem = await applyConnection(client, graph, topic('/switches/door/pressed'), node('/leds/desk'));
    stop();

    expect(problem).toBe('node is gone');
    expect(changes).toEqual([]);
  });
});

describe('canSend / canReceive', () => {
  const byName = (name: string) => graph.nodes.find((n) => n.name === name)!;

  it('lets a line start from a node that publishes exactly one topic', () => {
    expect(canSend(byName('/sensors/front'))).toBe(true);
    expect(canSend(byName('/servos/arm'))).toBe(true);
    expect(canSend(byName('/leds/desk'))).toBe(false);
  });

  it('lets a line end on a device whose input can be rewired', () => {
    for (const name of ['/leds/desk', '/buzzers/bell', '/servos/arm', '/motors/main', '/converters/near']) {
      expect(canReceive(byName(name))).toBe(true);
    }
    for (const name of ['/sensors/front', '/switches/door', '/safety_controller', '/rosbridge_websocket']) {
      expect(canReceive(byName(name))).toBe(false);
    }
  });
});
