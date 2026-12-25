import { useCallback, useEffect, useRef, useState } from 'react';
import { resolveTopic } from '../ros/devices';
import type { RosClient } from '../ros/types';
import { onDeviceTopicChanged, setDeviceTopic } from '../ros/wiring';
import { errorMessage, reportUnread } from './errors';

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
  // Whether the device was rewired since the node was last asked for its topic. The answer is
  // older than that, so it must not put the old topic back.
  const rewired = useRef(false);

  useEffect(() => {
    if (!connected) return;
    let cancelled = false;
    rewired.current = false;
    client
      .getParameter(node, parameter)
      .then((value) => {
        if (!cancelled && !rewired.current && typeof value === 'string') setTopic(resolveTopic(node, value));
      })
      .catch((e: unknown) => {
        if (!cancelled) reportUnread(e, onError);
      });
    return () => {
      cancelled = true;
    };
  }, [client, connected, node, onError, parameter]);

  // Follows a change made elsewhere (a line drawn in the graph) as well as its own.
  useEffect(
    () =>
      onDeviceTopicChanged((change) => {
        if (change.node !== node || change.parameter !== parameter) return;
        rewired.current = true;
        setTopic(change.topic);
      }),
    [node, parameter],
  );

  const remap = useCallback(
    async (next: string) => {
      try {
        await setDeviceTopic(client, node, parameter, next);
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
