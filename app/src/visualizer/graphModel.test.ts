import { describe, expect, it } from 'vitest';
import { buildGraph, edgeIdsForTopic } from './graphModel';

describe('buildGraph', () => {
  const { nodes, edges } = buildGraph();
  const byId = new Map(nodes.map((n) => [n.id, n]));

  it('contains the three ROS nodes and two topics from the spec', () => {
    const rosNodes = nodes.filter((n) => n.type === 'rosNode').map((n) => n.data.label);
    const topics = nodes.filter((n) => n.type === 'topic').map((n) => n.data.label);
    expect(rosNodes).toEqual(['/virtual_distance_sensor', '/safety_controller', '/virtual_motor']);
    expect(topics).toEqual(['/sensor/distance', '/cmd_vel']);
  });

  it('connects publishers to topics and topics to subscribers', () => {
    const links = edges.map((e) => `${byId.get(e.source)!.data.label} -> ${byId.get(e.target)!.data.label}`);
    expect(links).toEqual([
      '/virtual_distance_sensor -> /sensor/distance',
      '/sensor/distance -> /safety_controller',
      '/safety_controller -> /cmd_vel',
      '/cmd_vel -> /virtual_motor',
    ]);
  });

  it('tags each edge with the topic its messages travel on', () => {
    expect(edges.map((e) => e.data?.topic)).toEqual([
      '/sensor/distance',
      '/sensor/distance',
      '/cmd_vel',
      '/cmd_vel',
    ]);
  });

  it('lays the graph out left to right in data-flow order', () => {
    const xs = ['virtual_distance_sensor', 'topic_sensor_distance', 'safety_controller', 'topic_cmd_vel', 'virtual_motor'].map(
      (id) => byId.get(id)!.position.x,
    );
    expect([...xs].sort((a, b) => a - b)).toEqual(xs);
  });
});

describe('edgeIdsForTopic', () => {
  it('returns the publish and subscribe edges of a topic', () => {
    const { edges } = buildGraph();
    expect(edgeIdsForTopic(edges, '/cmd_vel')).toHaveLength(2);
    expect(edgeIdsForTopic(edges, '/unknown')).toEqual([]);
  });
});
