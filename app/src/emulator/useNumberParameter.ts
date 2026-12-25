import { useEffect, useMemo, useRef, useState } from 'react';
import type { RosClient } from '../ros/types';
import { errorMessage, reportUnread } from './errors';
import { LatestValueSender } from './LatestValueSender';

/**
 * A number parameter of a device node behind a slider: read from the node once connected, and
 * set as the slider moves. While a value is on its way only the latest one waits to be sent.
 */
export function useNumberParameter(
  client: RosClient,
  node: string,
  parameter: string,
  initial: number,
  connected: boolean,
  onError: (message: string) => void,
): [number, (next: number) => void] {
  const [value, setValue] = useState(initial);
  // Whether the value was set here since the node was last asked for its own. The answer is
  // older than that, so it must not put the control back.
  const touched = useRef(false);

  const sender = useMemo(
    () =>
      new LatestValueSender<number>(
        (next) => client.setParameter(node, parameter, next),
        (e) => onError(errorMessage(e)),
      ),
    [client, node, onError, parameter],
  );

  useEffect(() => {
    if (!connected) return;
    let cancelled = false;
    touched.current = false;
    client
      .getParameter(node, parameter)
      .then((current) => {
        if (!cancelled && !touched.current && typeof current === 'number') setValue(current);
      })
      .catch((e: unknown) => {
        if (!cancelled) reportUnread(e, onError);
      });
    return () => {
      cancelled = true;
    };
  }, [client, connected, node, onError, parameter]);

  const set = (next: number) => {
    touched.current = true;
    setValue(next);
    sender.push(next);
  };

  return [value, set];
}
