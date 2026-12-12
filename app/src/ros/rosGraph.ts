import type { RosClient } from './types';

/**
 * device: a virtual sensor or motor, or the world the diff drives run in. controller: /safety_controller.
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

export interface RosGraphService {
  name: string;
  type: string;
}

/** The part of the ROS graph KaiRos shows: the learning nodes and the topics between them. */
export interface RosGraph {
  nodes: RosGraphNode[];
  topics: RosGraphTopic[];
  /** Services a learner can call from the workbench. */
  services: RosGraphService[];
  /** Nodes whose parameters the workbench can read and change. */
  parameterNodes: string[];
  /** Actions a learner can send goals to, e.g. /servos/arm/move. */
  actions: RosGraphAction[];
  /** The name of every node, the infrastructure included; only what ROS itself hides is left out. */
  allNodes: string[];
  /** The nodes that send on each topic, those ROS itself hides included, as `ros2 topic pub` is one. */
  senders: Senders;
}

export type Senders = Readonly<Record<string, readonly string[]>>;

export interface RosGraphAction {
  name: string;
  /** e.g. kairos_interfaces/action/MoveServo */
  type: string;
}

export const GUI_NODE = '/rosbridge_websocket';

/** Topics that are meant to be shared: every node with a coordinate frame publishes on them. */
const SHARED_TOPICS = new Set(['/tf', '/tf_static']);

/** Whether several nodes publish on a topic whose subscribers would get their messages mixed. */
export function hasCompetingPublishers(topic: { name: string; publishers: number }): boolean {
  return topic.publishers > 1 && !SHARED_TOPICS.has(topic.name);
}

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
  // The room the diff drives run in comes and goes with the device manager, like a device.
  if (name === '/world') return 'device';
  if (/^\/(sensors|motors|switches|leds|thermometers|light_sensors|converters|servos|buzzers|ultrasonics|imus|lidars|gps|steppers|bldc_motors|linear_actuators|diff_drives|color_sensors)\/[^/]+$/.test(name)) return 'device';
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
  return !HIDDEN_NODES.has(name) && !isHiddenByRos(name);
}

const isHiddenByRos = (node: string) => node.split('/').at(-1)!.startsWith('_');

/** A name with a segment that starts with "_" is hidden by ROS convention, e.g. an action's /_action/feedback. */
const isHiddenName = (name: string) => name.split('/').some((segment) => segment.startsWith('_'));

const visibleTopics = (topics: string[]) => topics.filter((t) => !HIDDEN_TOPICS.has(t) && !isHiddenName(t)).sort();

/** Services every node has: parameter access and type descriptions. The workbench has its own tab for parameters. */
const BUILTIN_SERVICES = new Set([
  'describe_parameters',
  'get_parameter_types',
  'get_parameters',
  'get_type_description',
  'list_parameters',
  'set_parameters',
  'set_parameters_atomically',
]);
/** Nodes that serve rosbridge itself; their services and parameters are not for learners. */
const INFRASTRUCTURE_NODES = new Set(['/rosapi', '/rosapi_params', GUI_NODE]);

const splitService = (service: string) => {
  const slash = service.lastIndexOf('/');
  return { node: service.slice(0, slash), name: service.slice(slash + 1) };
};

const isInfrastructure = (node: string) =>
  INFRASTRUCTURE_NODES.has(node) || node.split('/').some((segment) => segment.startsWith('_'));

function visibleServices(services: RosGraphService[]): RosGraphService[] {
  return services
    .filter(({ name }) => {
      const { node, name: last } = splitService(name);
      return !BUILTIN_SERVICES.has(last) && !isInfrastructure(node);
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

function parameterNodes(services: RosGraphService[]): string[] {
  return services
    .map(({ name }) => splitService(name))
    .filter(({ node, name }) => name === 'list_parameters' && node !== '' && !isInfrastructure(node))
    .map(({ node }) => node)
    .sort();
}

const SEND_GOAL_SERVICE = '/_action/send_goal';
const SEND_GOAL_TYPE = '_SendGoal';

/** An action server shows up in the graph as hidden services; its send_goal service names it. */
function actions(services: RosGraphService[]): RosGraphAction[] {
  return services
    .filter(({ name, type }) => name.endsWith(SEND_GOAL_SERVICE) && type.endsWith(SEND_GOAL_TYPE))
    .map(({ name, type }) => ({
      name: name.slice(0, -SEND_GOAL_SERVICE.length),
      type: type.slice(0, -SEND_GOAL_TYPE.length),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** kairos_interfaces/srv/GetGraph response. */
interface GetGraphResponse {
  nodes: { name: string; publishing: string[]; subscribing: string[] }[];
  topics: { name: string; type: string }[];
  /** Missing when the ROS 2 image predates the services field. */
  services?: RosGraphService[];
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
  const senders: Record<string, string[]> = {};
  for (const { name, publishing } of response.nodes) {
    for (const topic of visibleTopics(publishing)) (senders[topic] ??= []).push(name);
  }
  for (const names of Object.values(senders)) names.sort();
  const publishers = (topic: string) => nodes.filter((n) => n.publishing.includes(topic)).length;
  return {
    nodes,
    topics: [...topicNames].sort().map((name) => ({ name, type: typeOf.get(name) ?? '', publishers: publishers(name) })),
    services: visibleServices(response.services ?? []),
    parameterNodes: parameterNodes(response.services ?? []),
    actions: actions(response.services ?? []),
    allNodes: [...new Set(response.nodes.map((n) => n.name))].filter((name) => !isHiddenByRos(name)).sort(),
    senders,
  };
}
