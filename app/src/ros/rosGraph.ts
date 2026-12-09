import type { RosClient } from './types';

/**
 * device: a virtual sensor or motor. controller: /safety_controller.
 * gui: rosbridge publishing what the user sends from the topic injector.
 * external: anything else, e.g. a node started with `ros2 run` or a microcontroller.
 */
export type NodeKind = 'device' | 'controller' | 'gui' | 'external';

export interface RosGraphNode {
  name: string;
  kind: NodeKind;
  publishing: string[];
  subscribing: string[];
}

export interface RosGraphTopic {
  name: string;
  type: string;
  /** Number of nodes in the graph that publish on the topic. */
  publishers: number;
}

/** The part of the ROS graph KaiRos draws: the learning nodes and the topics between them. */
export interface RosGraph {
  nodes: RosGraphNode[];
  topics: RosGraphTopic[];
}

export const GUI_NODE = '/rosbridge_websocket';

/** Infrastructure nodes that would only clutter the picture. */
const HIDDEN_NODES = new Set([
  '/rosapi',
  '/rosapi_params',
  '/device_manager',
  '/graph_inspector',
]);
const HIDDEN_TOPICS = new Set(['/rosout', '/parameter_events', '/client_count', '/connected_clients']);

export function nodeKind(name: string): NodeKind {
  if (name === GUI_NODE) return 'gui';
  if (name === '/safety_controller') return 'controller';
  if (/^\/(sensors|motors)\/[^/]+$/.test(name)) return 'device';
  return 'external';
}

/**
 * rosbridge subscribes to every topic the Visualizer draws, so only what it
 * publishes (the user's messages) is shown, and the node only while it publishes.
 */
function toGraphNode(node: { name: string; publishing: string[]; subscribing: string[] }): RosGraphNode | null {
  const kind = nodeKind(node.name);
  const publishing = visibleTopics(node.publishing);
  if (kind === 'gui') {
    return publishing.length > 0 ? { name: node.name, kind, publishing, subscribing: [] } : null;
  }
  return { name: node.name, kind, publishing, subscribing: visibleTopics(node.subscribing) };
}

function isVisibleNode(name: string): boolean {
  // Nodes whose last segment starts with "_" (e.g. the ros2 CLI daemon) are hidden by ROS convention.
  return !HIDDEN_NODES.has(name) && !name.split('/').at(-1)!.startsWith('_');
}

const visibleTopics = (topics: string[]) => topics.filter((t) => !HIDDEN_TOPICS.has(t)).sort();

/** kairos_interfaces/srv/GetGraph response. */
interface GetGraphResponse {
  nodes: { name: string; publishing: string[]; subscribing: string[] }[];
  topics: { name: string; type: string }[];
}

/**
 * Reads the current ROS graph from /graph_inspector in one call. (rosapi would need
 * one node_details call per node, and crashes when a node vanishes in between.)
 */
export async function fetchRosGraph(client: RosClient): Promise<RosGraph> {
  const response = await client.callService<GetGraphResponse>(
    '/graph_inspector/get_graph',
    'kairos_interfaces/srv/GetGraph',
    {},
  );
  const nodes = response.nodes
    .filter((n) => isVisibleNode(n.name))
    .map(toGraphNode)
    .filter((n): n is RosGraphNode => n !== null)
    .sort((a, b) => a.name.localeCompare(b.name));

  const typeOf = new Map(response.topics.map((t) => [t.name, t.type]));
  const topicNames = new Set(nodes.flatMap((n) => [...n.publishing, ...n.subscribing]));
  const publishers = (topic: string) => nodes.filter((n) => n.publishing.includes(topic)).length;
  return {
    nodes,
    topics: [...topicNames].sort().map((name) => ({ name, type: typeOf.get(name) ?? '', publishers: publishers(name) })),
  };
}
