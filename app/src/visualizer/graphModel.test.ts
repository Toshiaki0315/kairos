import { describe, expect, it } from 'vitest';
import { deviceGraph } from '../test/rosGraphFixtures';
import { buildGraph, edgeIdsForTopic } from './graphModel';

describe('buildGraph', () => {
  it('turns every ROS node and topic into a graph node', () => {
    const { nodes } = buildGraph(deviceGraph(['front'], ['main']));

    expect(nodes.filter((n) => n.type === 'rosNode').map((n) => n.data.label)).toEqual([
      '/motors/main',
      '/safety_controller',
      '/sensors/front',
    ]);
    expect(
      nodes.filter((n) => n.type === 'topic').map((n) => n.type === 'topic' && [n.data.label, n.data.messageType]),
    ).toEqual([
      ['/motors/main/cmd_vel', 'geometry_msgs/msg/Twist'],
      ['/sensors/front/distance', 'std_msgs/msg/Float32'],
    ]);
  });

  it('marks where a line can start and end: nodes publishing one topic, and devices with an input', () => {
    const { nodes } = buildGraph(deviceGraph(['front'], ['main']));
    const ends = Object.fromEntries(
      nodes.flatMap((n) => (n.type === 'rosNode' ? [[n.data.label, [n.data.canSend, n.data.canReceive]]] : [])),
    );

    expect(ends).toEqual({
      '/motors/main': [false, true],
      '/safety_controller': [true, false],
      '/sensors/front': [true, false],
    });
  });

  it('connects publishers to topics and topics to subscribers, tagged with the topic', () => {
    const { nodes, edges } = buildGraph(deviceGraph(['front'], ['main']));
    const label = new Map(nodes.map((n) => [n.id, n.data.label]));

    expect(edges.map((e) => `${label.get(e.source)} -> ${label.get(e.target)} [${e.data?.topic}]`).sort()).toEqual([
      '/motors/main/cmd_vel -> /motors/main [/motors/main/cmd_vel]',
      '/safety_controller -> /motors/main/cmd_vel [/motors/main/cmd_vel]',
      '/sensors/front -> /sensors/front/distance [/sensors/front/distance]',
      '/sensors/front/distance -> /safety_controller [/sensors/front/distance]',
    ]);
  });

  it('lays the graph out left to right in data-flow order', () => {
    const { nodes } = buildGraph(deviceGraph(['front'], ['main']));
    const x = (label: string) => nodes.find((n) => n.data.label === label)!.position.x;

    const order = ['/sensors/front', '/sensors/front/distance', '/safety_controller', '/motors/main/cmd_vel', '/motors/main'];
    const xs = order.map(x);
    expect(new Set(xs).size).toBe(order.length);
    expect([...xs].sort((a, b) => a - b)).toEqual(xs);
  });

  it('stacks the devices of one column without overlap, centred on the controller', () => {
    const { nodes } = buildGraph(deviceGraph(['front', 'rear', 'side'], ['left', 'right']));
    const pos = (label: string) => nodes.find((n) => n.data.label === label)!.position;

    const sensorYs = ['/sensors/front', '/sensors/rear', '/sensors/side'].map((l) => pos(l).y);
    expect(new Set(['/sensors/front', '/sensors/rear', '/sensors/side'].map((l) => pos(l).x)).size).toBe(1);
    expect(sensorYs[0]).toBeLessThan(sensorYs[1]);
    expect(sensorYs[1]).toBeLessThan(sensorYs[2]);
    expect(sensorYs[1]).toBe(pos('/safety_controller').y);
    const motorYs = ['/motors/left', '/motors/right'].map((l) => pos(l).y);
    expect((motorYs[0] + motorYs[1]) / 2).toBe(pos('/safety_controller').y);
  });

  it('carries the node kind and the publisher count of each topic', () => {
    const graph = deviceGraph(['front'], ['main']);
    graph.nodes.push({ name: '/rosbridge_websocket', kind: 'gui', publishing: ['/motors/main/cmd_vel'], subscribing: [] });
    graph.topics.find((t) => t.name === '/motors/main/cmd_vel')!.publishers = 2;

    const { nodes } = buildGraph(graph);
    const data = new Map(nodes.map((n) => [n.id, n.data]));

    expect(data.get('node:/rosbridge_websocket')).toMatchObject({ kind: 'gui' });
    expect(data.get('node:/safety_controller')).toMatchObject({ kind: 'controller' });
    expect(data.get('topic:/motors/main/cmd_vel')).toMatchObject({ publishers: 2 });
    expect(data.get('topic:/sensors/front/distance')).toMatchObject({ publishers: 1 });
  });

  it('puts a source right before what it feeds instead of in the first column', () => {
    const graph = deviceGraph(['front'], ['main']);
    graph.nodes.push({ name: '/rosbridge_websocket', kind: 'gui', publishing: ['/motors/main/cmd_vel'], subscribing: [] });
    graph.nodes.find((n) => n.name === '/safety_controller')!.subscribing.push('/emergency_stop');
    graph.topics.push({ name: '/emergency_stop', type: 'std_msgs/msg/Bool', publishers: 0 });

    const x = new Map(buildGraph(graph).nodes.map((n) => [n.id, n.position.x]));

    expect(x.get('node:/rosbridge_websocket')).toBe(x.get('node:/safety_controller'));
    expect(x.get('topic:/emergency_stop')).toBe(x.get('topic:/sensors/front/distance'));
    expect(x.get('node:/sensors/front')).toBe(0);
  });

  it('returns an empty graph for an empty ROS graph', () => {
    expect(buildGraph({ nodes: [], topics: [] })).toEqual({ nodes: [], edges: [] });
  });
});

describe('buildGraph: competing publishers', () => {
  const competing = (graph: ReturnType<typeof deviceGraph>) =>
    buildGraph(graph).nodes.flatMap((n) => (n.type === 'topic' && n.data.competing ? [n.data.label] : []));

  it('marks a topic with two publishers, but not /tf', () => {
    const graph = deviceGraph(['front'], ['main']);
    graph.topics.find((t) => t.name === '/motors/main/cmd_vel')!.publishers = 2;
    graph.topics.push({ name: '/tf', type: 'tf2_msgs/msg/TFMessage', publishers: 2 });

    expect(competing(graph)).toEqual(['/motors/main/cmd_vel']);
  });
});

describe('edgeIdsForTopic', () => {
  it('returns the publish and subscribe edges of a topic', () => {
    const { edges } = buildGraph(deviceGraph(['front'], ['left', 'right']));
    expect(edgeIdsForTopic(edges, '/motors/left/cmd_vel')).toHaveLength(2);
    expect(edgeIdsForTopic(edges, '/unknown')).toEqual([]);
  });
});
