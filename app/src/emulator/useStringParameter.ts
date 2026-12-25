import { useCallback, useEffect, useRef, useState } from 'react';
import type { RosClient } from '../ros/types';
import { errorMessage, reportUnread } from './errors';

/**
 * A string parameter of a device node (an LED's color, say): read from the node once connected,
 * and a way to set it. The control shows a new value at once and goes back if the node refuses.
 */
export function useStringParameter<T extends string>(
  client: RosClient,
  node: string,
  parameter: string,
  initial: T,
  accepts: (value: unknown) => value is T,
  connected: boolean,
  onError: (message: string) => void,
): [T, (next: T) => Promise<void>] {
  const [value, setValue] = useState<T>(initial);
  // Whether the value was set here since the node was last asked for its own. The answer is
  // older than that, so it must not put the control back.
  const touched = useRef(false);

  useEffect(() => {
    if (!connected) return;
    let cancelled = false;
    touched.current = false;
    client
      .getParameter(node, parameter)
      .then((current) => {
        if (!cancelled && !touched.current && accepts(current)) setValue(current);
      })
      .catch((e: unknown) => {
        if (!cancelled) reportUnread(e, onError);
      });
    return () => {
      cancelled = true;
    };
  }, [accepts, client, connected, node, onError, parameter]);

  const set = useCallback(
    async (next: T) => {
      touched.current = true;
      let previous: T | undefined;
      setValue((current) => {
        previous = current;
        return next;
      });
      try {
        await client.setParameter(node, parameter, next);
      } catch (e) {
        if (previous !== undefined) setValue(previous);
        onError(errorMessage(e));
      }
    },
    [client, node, onError, parameter],
  );

  return [value, set];
}
