import { MessageTypes } from '../ros/graph';
import type { RosGraph, RosGraphNode } from '../ros/rosGraph';
import type { RosClient } from '../ros/types';
import { setDeviceTopic } from '../ros/wiring';

/**
 * Drawing a line in the graph: from a topic (or a node that publishes one topic) to a device
 * with one input. The line is made by pointing the receiver's `topic` parameter at the topic.
 */

/** What each kind of receiving device reads on the topic its `topic` parameter names. */
const RECEIVER_TYPES: Record<string, string> = {
  motors: MessageTypes.twist,
  leds: MessageTypes.bool,
  buzzers: MessageTypes.bool,
  servos: MessageTypes.float32,
  converters: MessageTypes.float32,
  color_sensors: MessageTypes.colorRGBA,
  steppers: MessageTypes.int32,
  bldc_motors: MessageTypes.float64,
  linear_actuators: MessageTypes.float64,
  diff_drives: MessageTypes.twist,
};
const INPUT_PARAMETER = 'topic';

export type ConnectionPlan =
  | { ok: true; node: string; parameter: string; topic: string }
  | { ok: false; reason: string };

const NODE_PREFIX = 'node:';
const TOPIC_PREFIX = 'topic:';

/** The message type a device node takes on its input, or undefined when it has no input to rewire. */
function receiverType(node: RosGraphNode): string | undefined {
  if (node.kind !== 'device') return undefined;
  const namespace = /^\/([^/]+)\/[^/]+$/.exec(node.name)?.[1];
  return namespace === undefined ? undefined : RECEIVER_TYPES[namespace];
}

/** Whether a line can start from the node itself: it must be clear which topic is meant. */
export function canSend(node: RosGraphNode): boolean {
  return node.publishing.length === 1;
}

/** Whether a line can end on the node. */
export function canReceive(node: RosGraphNode): boolean {
  return receiverType(node) !== undefined;
}

const refuse = (reason: string): ConnectionPlan => ({ ok: false, reason });

/** What to change for a line from `sourceId` to `targetId` (ids of the graph's cards), or why it cannot be drawn. */
export function planConnection(graph: RosGraph, sourceId: string, targetId: string): ConnectionPlan {
  const nodeNamed = (name: string) => graph.nodes.find((n) => n.name === name);

  let topicName: string;
  if (sourceId.startsWith(TOPIC_PREFIX)) {
    topicName = sourceId.slice(TOPIC_PREFIX.length);
  } else {
    const sender = nodeNamed(sourceId.slice(NODE_PREFIX.length));
    if (!sender) return refuse('線の始まりがグラフにありません');
    if (sender.publishing.length === 0) return refuse(`${sender.name} は何も送っていません`);
    if (sender.publishing.length > 1) {
      return refuse(`${sender.name} は複数のトピックを送っています。トピックから線を引いてください`);
    }
    topicName = sender.publishing[0];
  }
  const topic = graph.topics.find((t) => t.name === topicName);
  if (!topic) return refuse('線の始まりがグラフにありません');

  if (!targetId.startsWith(NODE_PREFIX)) return refuse('線の終わりは、入力を持つノードにしてください');
  const receiver = nodeNamed(targetId.slice(NODE_PREFIX.length));
  if (!receiver) return refuse('線の終わりがグラフにありません');
  if (receiver.kind === 'controller') {
    return refuse('安全制御の入力は、Emulator の安全制御カードの「結線変更」で追加してください');
  }
  const wanted = receiverType(receiver);
  if (wanted === undefined) return refuse(`${receiver.name} には、つなぎ変えられる入力がありません`);

  if (receiver.publishing.includes(topic.name)) {
    return refuse(`${receiver.name} 自身の出力を、その入力にはつなげません`);
  }
  if (receiver.subscribing.includes(topic.name)) {
    return refuse(`${receiver.name} はすでに ${topic.name} を受け取っています`);
  }
  if (topic.type !== wanted) {
    return refuse(`型が合いません: ${topic.name} は ${topic.type}、${receiver.name} が受け取るのは ${wanted} です`);
  }
  return { ok: true, node: receiver.name, parameter: INPUT_PARAMETER, topic: topic.name };
}

/** Draws the line: rewires the receiver. Resolves to null, or to why the line could not be drawn. */
export async function applyConnection(
  client: RosClient,
  graph: RosGraph,
  sourceId: string,
  targetId: string,
): Promise<string | null> {
  const plan = planConnection(graph, sourceId, targetId);
  if (!plan.ok) return plan.reason;
  try {
    await setDeviceTopic(client, plan.node, plan.parameter, plan.topic);
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}
