import { describe, expect, it } from 'vitest';
import type { RosGraph, RosGraphNode } from '../ros/rosGraph';
import { FakeRosClient } from '../ros/testing/FakeRosClient';
import { onDeviceTopicChanged } from '../ros/wiring';
import { applyConnection, canReceive, canSend, planConnection } from './connection';

const FLOAT32 = 'std_msgs/msg/Float32';
const BOOL = 'std_msgs/msg/Bool';
const TWIST = 'geometry_msgs/msg/Twist';
const COLOR = 'std_msgs/msg/ColorRGBA';
const INT32 = 'std_msgs/msg/Int32';
const FLOAT64 = 'std_msgs/msg/Float64';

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
    device('/leds/desk', ['/leds/desk/light'], ['/leds/desk/on']),
    device('/color_sensors/eye', ['/color_sensors/eye/color', '/color_sensors/eye/name'], ['/color_sensors/eye/input']),
    device('/buzzers/bell', [], ['/switches/door/pressed']),
    device('/servos/arm', ['/servos/arm/position'], ['/servos/arm/angle']),
    device('/motors/main', ['/motors/main/speed'], ['/motors/main/cmd_vel']),
    device('/steppers/table', ['/steppers/table/joint_states'], ['/steppers/table/steps']),
    device('/bldc_motors/wheel', ['/bldc_motors/wheel/joint_states'], ['/bldc_motors/wheel/command']),
    device('/linear_actuators/lift', ['/linear_actuators/lift/joint_states'], ['/linear_actuators/lift/command']),
    device('/diff_drives/rover', ['/diff_drives/rover/odom'], ['/diff_drives/rover/cmd_vel']),
    device('/my_speed', ['/my_rad_per_s'], []),
    device('/my_counter', ['/my_count'], []),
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
    { name: '/leds/desk/light', type: COLOR, publishers: 1 },
    { name: '/color_sensors/eye/input', type: COLOR, publishers: 0 },
    { name: '/servos/arm/angle', type: FLOAT32, publishers: 0 },
    { name: '/servos/arm/position', type: FLOAT32, publishers: 1 },
    { name: '/motors/main/cmd_vel', type: TWIST, publishers: 1 },
    { name: '/motors/main/speed', type: FLOAT32, publishers: 1 },
    { name: '/emergency_stop', type: BOOL, publishers: 0 },
    { name: '/my_count', type: INT32, publishers: 1 },
    { name: '/steppers/table/steps', type: INT32, publishers: 0 },
    { name: '/my_rad_per_s', type: FLOAT64, publishers: 1 },
    { name: '/bldc_motors/wheel/command', type: FLOAT64, publishers: 0 },
    { name: '/linear_actuators/lift/command', type: FLOAT64, publishers: 0 },
    { name: '/diff_drives/rover/cmd_vel', type: TWIST, publishers: 0 },
  ],
  services: [],
  parameterNodes: [],
  actions: [],
  allNodes: [],
  senders: {},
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

  it('wires a differential drive base to a topic of Twist, such as the safety controller output', () => {
    expect(planConnection(graph, topic('/motors/main/cmd_vel'), node('/diff_drives/rover'))).toEqual({
      ok: true,
      node: '/diff_drives/rover',
      parameter: 'topic',
      topic: '/motors/main/cmd_vel',
    });
    expect(planConnection(graph, topic('/my_rad_per_s'), node('/diff_drives/rover'))).toMatchObject({ ok: false });
  });

  it('wires a linear actuator to a topic of positions (Float64), and refuses a Float32 one', () => {
    expect(planConnection(graph, topic('/my_rad_per_s'), node('/linear_actuators/lift'))).toEqual({
      ok: true,
      node: '/linear_actuators/lift',
      parameter: 'topic',
      topic: '/my_rad_per_s',
    });
    expect(planConnection(graph, topic('/sensors/front/distance'), node('/linear_actuators/lift'))).toMatchObject({ ok: false });
  });

  it('wires a BLDC motor to a topic of velocities (Float64), and refuses a Float32 one', () => {
    expect(planConnection(graph, node('/my_speed'), node('/bldc_motors/wheel'))).toEqual({
      ok: true,
      node: '/bldc_motors/wheel',
      parameter: 'topic',
      topic: '/my_rad_per_s',
    });
    expect(planConnection(graph, topic('/sensors/front/distance'), node('/bldc_motors/wheel'))).toMatchObject({ ok: false });
  });

  it('wires a stepper motor to a topic of step counts (Int32), and refuses one of another type', () => {
    expect(planConnection(graph, node('/my_counter'), node('/steppers/table'))).toEqual({
      ok: true,
      node: '/steppers/table',
      parameter: 'topic',
      topic: '/my_count',
    });
    expect(planConnection(graph, topic('/sensors/front/distance'), node('/steppers/table'))).toMatchObject({ ok: false });
  });

  it('points a color sensor at the light of an LED, from the LED itself or its light topic', () => {
    const wired = { ok: true, node: '/color_sensors/eye', parameter: 'topic', topic: '/leds/desk/light' };
    expect(planConnection(graph, node('/leds/desk'), node('/color_sensors/eye'))).toEqual(wired);
    expect(planConnection(graph, topic('/leds/desk/light'), node('/color_sensors/eye'))).toEqual(wired);
    expect(planConnection(graph, topic('/switches/door/pressed'), node('/color_sensors/eye'))).toMatchObject({ ok: false });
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
    expect(planConnection(graph, node('/buzzers/bell'), node('/leds/desk'))).toEqual({
      ok: false,
      reason: '/buzzers/bell は何も送っていません',
    });
    expect(planConnection(graph, node('/color_sensors/eye'), node('/leds/desk'))).toEqual({
      ok: false,
      reason: '/color_sensors/eye は複数のトピックを送っています。トピックから線を引いてください',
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
    expect(canSend(byName('/leds/desk'))).toBe(true);
    expect(canSend(byName('/buzzers/bell'))).toBe(false);
    expect(canSend(byName('/color_sensors/eye'))).toBe(false);
  });

  it('lets a line end on a device whose input can be rewired', () => {
    for (const name of ['/leds/desk', '/buzzers/bell', '/servos/arm', '/motors/main', '/converters/near', '/color_sensors/eye', '/steppers/table', '/bldc_motors/wheel', '/linear_actuators/lift', '/diff_drives/rover']) {
      expect(canReceive(byName(name))).toBe(true);
    }
    for (const name of ['/sensors/front', '/switches/door', '/safety_controller', '/rosbridge_websocket']) {
      expect(canReceive(byName(name))).toBe(false);
    }
  });
});
