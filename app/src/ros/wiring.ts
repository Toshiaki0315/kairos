import { resolveTopic } from './devices';
import type { RosClient } from './types';

/**
 * Rewiring a device: its `topic` parameter (or another topic parameter) names what it publishes
 * or listens on. A device can be rewired from more than one place (its card, a line drawn in
 * the graph), so every change made here is announced to whoever shows that device.
 */

export interface DeviceTopicChange {
  node: string;
  parameter: string;
  /** The full topic name. */
  topic: string;
}

type Listener = (change: DeviceTopicChange) => void;
const listeners = new Set<Listener>();

/** Calls `listener` after every successful setDeviceTopic. Returns a function that stops it. */
export function onDeviceTopicChanged(listener: Listener): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Sets a topic parameter of a device node, then announces the change. Rejects when the node refuses. */
export async function setDeviceTopic(client: RosClient, node: string, parameter: string, topic: string): Promise<void> {
  await client.setParameter(node, parameter, topic);
  const change = { node, parameter, topic: resolveTopic(node, topic) };
  for (const listener of [...listeners]) listener(change);
}
