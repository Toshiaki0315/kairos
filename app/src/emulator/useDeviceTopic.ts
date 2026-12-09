import { useCallback, useEffect, useState } from 'react';
import { resolveTopic } from '../ros/devices';
import type { RosClient } from '../ros/types';
import { errorMessage } from './errors';

/**
 * The topic a device node publishes or listens on, read from its `topic`
 * parameter, and a way to rewire it. Returns the full topic name.
 */
export function useDeviceTopic(
  client: RosClient,
  node: string,
  defaultTopic: string,
  connected: boolean,
  onError: (message: string) => void,
): [string, (topic: string) => Promise<boolean>] {
  const [topic, setTopic] = useState(defaultTopic);

  useEffect(() => {
    if (!connected) return;
    let cancelled = false;
    client
      .getParameter(node, 'topic')
      .then((value) => {
        if (!cancelled && typeof value === 'string') setTopic(resolveTopic(node, value));
      })
      .catch((e: unknown) => {
        if (!cancelled) onError(errorMessage(e));
      });
    return () => {
      cancelled = true;
    };
  }, [client, connected, node, onError]);

  const remap = useCallback(
    async (next: string) => {
      try {
        await client.setParameter(node, 'topic', next);
        setTopic(resolveTopic(node, next));
        return true;
      } catch (e) {
        onError(errorMessage(e));
        return false;
      }
    },
    [client, node, onError],
  );

  return [topic, remap];
}
