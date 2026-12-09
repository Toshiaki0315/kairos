import type { RosClient } from './types';

export interface RosGraphNode {
  name: string;
  publishing: string[];
  subscribing: string[];
}

export interface RosGraphTopic {
  name: string;
  type: string;
}

/** The part of the ROS graph KaiRos draws: the learning nodes and the topics between them. */
export interface RosGraph {
  nodes: RosGraphNode[];
  topics: RosGraphTopic[];
}

/** Infrastructure nodes that would only clutter the picture. */
const HIDDEN_NODES = new Set([
  '/rosbridge_websocket',
  '/rosapi',
  '/rosapi_params',
  '/device_manager',
  '/graph_inspector',
]);
const HIDDEN_TOPICS = new Set(['/rosout', '/parameter_events']);

function isVisibleNode(name: string): boolean {
  // Nodes whose last segment starts with "_" (e.g. the ros2 CLI daemon) are hidden by ROS convention.
  return !HIDDEN_NODES.has(name) && !name.split('/').at(-1)!.startsWith('_');
}

const visibleTopics = (topics: string[]) => topics.filter((t) => !HIDDEN_TOPICS.has(t)).sort();

/** kairos_interfaces/srv/GetGraph response. */
interface GetGraphResponse {
  nodes: RosGraphNode[];
  topics: RosGraphTopic[];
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
    .map((n) => ({ name: n.name, publishing: visibleTopics(n.publishing), subscribing: visibleTopics(n.subscribing) }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const typeOf = new Map(response.topics.map((t) => [t.name, t.type]));
  const topicNames = new Set(nodes.flatMap((n) => [...n.publishing, ...n.subscribing]));
  return {
    nodes,
    topics: [...topicNames].sort().map((name) => ({ name, type: typeOf.get(name) ?? '' })),
  };
}
