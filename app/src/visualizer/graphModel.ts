import { MarkerType, type Edge, type Node } from '@xyflow/react';
import { hasCompetingPublishers, type NodeKind, type RosGraph } from '../ros/rosGraph';
import { canReceive, canSend } from './connection';

/** canSend / canReceive: whether a line can be drawn from / to the node (see connection.ts). */
export type RosNodeData = { label: string; kind: NodeKind; canSend: boolean; canReceive: boolean };
export type TopicNodeData = {
  label: string;
  messageType: string;
  publishers: number;
  /** Several publishers whose messages get mixed (not so for /tf). */
  competing: boolean;
};
export type FlowNode = Node<RosNodeData, 'rosNode'> | Node<TopicNodeData, 'topic'>;
export type PacketEdgeData = { topic: string };
export type FlowEdge = Edge<PacketEdgeData, 'packet'>;

const COLUMN_WIDTH = 340;
const ROW_HEIGHT = 110;

const nodeId = (name: string) => `node:${name}`;
const topicId = (name: string) => `topic:${name}`;

function edge(source: string, target: string, topic: string): FlowEdge {
  return {
    id: `${source}->${target}`,
    source,
    target,
    type: 'packet',
    markerEnd: { type: MarkerType.ArrowClosed },
    data: { topic },
  };
}

/**
 * Column of every vertex: the length of the longest path reaching it, so data
 * flows left to right (sensor -> topic -> controller -> topic -> motor). Sources
 * are then moved next to what they feed.
 */
function columns(ids: string[], edges: FlowEdge[]): Map<string, number> {
  const column = new Map(ids.map((id) => [id, 0]));
  // At most |V| rounds of relaxation; the bound also stops on accidental cycles.
  for (let round = 0; round < ids.length; round++) {
    let changed = false;
    for (const e of edges) {
      const next = column.get(e.source)! + 1;
      if (next > column.get(e.target)!) {
        column.set(e.target, next);
        changed = true;
      }
    }
    if (!changed) break;
  }
  // A vertex nothing flows into (a sensor, the GUI sender, a topic nobody publishes)
  // sits right before the first vertex it feeds, so its edges stay short.
  const hasIncoming = new Set(edges.map((e) => e.target));
  for (const id of ids) {
    if (hasIncoming.has(id)) continue;
    const targets = edges.filter((e) => e.source === id).map((e) => column.get(e.target)!);
    if (targets.length > 0) column.set(id, Math.max(0, Math.min(...targets) - 1));
  }
  return column;
}

/** Graph for React Flow: ROS nodes and topics as cards, edges from publishers to subscribers through topics. */
export function buildGraph(graph: Pick<RosGraph, 'nodes' | 'topics'>): { nodes: FlowNode[]; edges: FlowEdge[] } {
  const edges = graph.nodes.flatMap((node) => [
    ...node.publishing.map((topic) => edge(nodeId(node.name), topicId(topic), topic)),
    ...node.subscribing.map((topic) => edge(topicId(topic), nodeId(node.name), topic)),
  ]);

  const flowNodes: FlowNode[] = [
    ...graph.nodes.map((n): FlowNode => ({
      id: nodeId(n.name),
      type: 'rosNode',
      position: { x: 0, y: 0 },
      data: { label: n.name, kind: n.kind, canSend: canSend(n), canReceive: canReceive(n) },
    })),
    ...graph.topics.map((t): FlowNode => ({
      id: topicId(t.name),
      type: 'topic',
      position: { x: 0, y: 0 },
      data: { label: t.name, messageType: t.type, publishers: t.publishers, competing: hasCompetingPublishers(t) },
    })),
  ];

  const column = columns(
    flowNodes.map((n) => n.id),
    edges,
  );
  const byColumn = new Map<number, FlowNode[]>();
  for (const node of flowNodes) {
    const c = column.get(node.id)!;
    byColumn.set(c, [...(byColumn.get(c) ?? []), node]);
  }
  // Each column is sorted by name and centred on y = 0.
  for (const [c, members] of byColumn) {
    members.sort((a, b) => a.data.label.localeCompare(b.data.label));
    members.forEach((node, row) => {
      node.position = { x: c * COLUMN_WIDTH, y: (row - (members.length - 1) / 2) * ROW_HEIGHT };
    });
  }

  return { nodes: flowNodes, edges };
}

export function edgeIdsForTopic(edges: FlowEdge[], topic: string): string[] {
  return edges.filter((e) => e.data?.topic === topic).map((e) => e.id);
}
