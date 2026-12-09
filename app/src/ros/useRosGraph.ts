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
  connectedRef.current = connected;

  const refresh = useCallback(async () => {
    try {
      const next = await fetchRosGraph(client);
      // A reply that arrives after the connection dropped must not bring back a stale graph.
      if (!connectedRef.current) return;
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
      setGraph(null);
      return;
    }
    void refresh();
    const timer = setInterval(() => void refresh(), intervalMs);
    return () => clearInterval(timer);
  }, [connected, intervalMs, refresh]);

  return { graph, refresh };
}
