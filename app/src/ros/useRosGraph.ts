import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchRosGraph, type RosGraph } from './rosGraph';
import type { RosClient, RosConnectionState } from './types';

export interface RosGraphState {
  /** null until the first fetch succeeds, and while disconnected. */
  graph: RosGraph | null;
  /** Fetch now, e.g. right after adding or removing a device. */
  refresh: () => Promise<void>;
}

/** Polls the ROS graph while connected. The graph object only changes when the graph does. */
export function useRosGraph(client: RosClient, connectionState: RosConnectionState, intervalMs = 1000): RosGraphState {
  const [graph, setGraph] = useState<RosGraph | null>(null);
  const signature = useRef('');
  const connected = connectionState === 'connected';
  const connectedRef = useRef(connected);
  useEffect(() => {
    connectedRef.current = connected;
  }, [connected]);

  // Drop the graph as soon as the connection goes (adjusting state while rendering, not in an effect).
  const [wasConnected, setWasConnected] = useState(connected);
  if (connected !== wasConnected) {
    setWasConnected(connected);
    if (!connected) setGraph(null);
  }

  // Looks at the graph are numbered: one can still be on its way when the next starts (the
  // poll, and a refresh right after a device is added or removed), and they can answer out of order.
  const started = useRef(0);
  const applied = useRef(0);

  const refresh = useCallback(async () => {
    const look = ++started.current;
    try {
      const next = await fetchRosGraph(client);
      // A reply that arrives after the connection dropped must not bring back a stale graph.
      if (!connectedRef.current) return;
      // Nor must a slow reply that a later look has already overtaken.
      if (look < applied.current) return;
      applied.current = look;
      const nextSignature = JSON.stringify(next);
      if (nextSignature !== signature.current) {
        signature.current = nextSignature;
        setGraph(next);
      }
    } catch {
      // The graph inspector may not be up yet right after the container starts; the next poll retries.
    }
  }, [client]);

  useEffect(() => {
    if (!connected) {
      signature.current = '';
      return;
    }
    // refresh() only sets state after awaiting the reply, which the rule cannot see.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
    const timer = setInterval(() => void refresh(), intervalMs);
    return () => clearInterval(timer);
  }, [connected, intervalMs, refresh]);

  return { graph, refresh };
}
