import { useCallback, useEffect, useState } from 'react';
import { resolveTopic } from '../ros/devices';
import type { RosClient } from '../ros/types';
import { errorMessage } from './errors';

/**
 * The topic a device node publishes or listens on, read from its `topic` parameter
 * (or another one, e.g. a converter's `output_topic`), and a way to rewire it.
 * Returns the full topic name.
 */
export function useDeviceTopic(
  client: RosClient,
  node: string,
  defaultTopic: string,
  connected: boolean,
  onError: (message: string) => void,
  parameter = 'topic',
): [string, (topic: string) => Promise<boolean>] {
  const [topic, setTopic] = useState(defaultTopic);

  useEffect(() => {
    if (!connected) return;
    let cancelled = false;
    client
      .getParameter(node, parameter)
      .then((value) => {
        if (!cancelled && typeof value === 'string') setTopic(resolveTopic(node, value));
      })
      .catch((e: unknown) => {
        if (!cancelled) onError(errorMessage(e));
      });
    return () => {
      cancelled = true;
    };
  }, [client, connected, node, onError, parameter]);

  const remap = useCallback(
    async (next: string) => {
      try {
        await client.setParameter(node, parameter, next);
        setTopic(resolveTopic(node, next));
        return true;
      } catch (e) {
        onError(errorMessage(e));
        return false;
      }
    },
    [client, node, onError, parameter],
  );

  return [topic, remap];
}
