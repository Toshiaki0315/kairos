import { MarkerType, type Edge, type Node } from '@xyflow/react';
import { RosNodes, RosTopics } from '../ros/graph';

export type RosNodeData = { label: string };
export type TopicNodeData = { label: string; messageType: string };
export type RosGraphNode = Node<RosNodeData, 'rosNode'> | Node<TopicNodeData, 'topic'>;
export type PacketEdgeData = { topic: string };
export type RosGraphEdge = Edge<PacketEdgeData, 'packet'>;

const COLUMN_WIDTH = 340;
const ROW_Y = 80;

function rosNode(id: string, column: number): RosGraphNode {
  return { id, type: 'rosNode', position: { x: column * COLUMN_WIDTH, y: ROW_Y }, data: { label: `/${id}` } };
}

function topicNode(id: string, topic: { name: string; type: string }, column: number): RosGraphNode {
  return {
    id,
    type: 'topic',
    position: { x: column * COLUMN_WIDTH, y: ROW_Y },
    data: { label: topic.name, messageType: topic.type },
  };
}

function edge(source: string, target: string, topic: string): RosGraphEdge {
  return {
    id: `${source}->${target}`,
    source,
    target,
    type: 'packet',
    markerEnd: { type: MarkerType.ArrowClosed },
    data: { topic },
  };
}

/** Node/topic graph from docs/SPEC.md, laid out left to right in data-flow order. */
export function buildGraph(): { nodes: RosGraphNode[]; edges: RosGraphEdge[] } {
  const distanceTopic = 'topic_sensor_distance';
  const cmdVelTopic = 'topic_cmd_vel';
  const nodes = [
    rosNode(RosNodes.distanceSensor, 0),
    topicNode(distanceTopic, RosTopics.distance, 1),
    rosNode(RosNodes.safetyController, 2),
    topicNode(cmdVelTopic, RosTopics.cmdVel, 3),
    rosNode(RosNodes.motor, 4),
  ];
  const edges = [
    edge(RosNodes.distanceSensor, distanceTopic, RosTopics.distance.name),
    edge(distanceTopic, RosNodes.safetyController, RosTopics.distance.name),
    edge(RosNodes.safetyController, cmdVelTopic, RosTopics.cmdVel.name),
    edge(cmdVelTopic, RosNodes.motor, RosTopics.cmdVel.name),
  ];
  return { nodes, edges };
}

export function edgeIdsForTopic(edges: RosGraphEdge[], topic: string): string[] {
  return edges.filter((e) => e.data?.topic === topic).map((e) => e.id);
}
