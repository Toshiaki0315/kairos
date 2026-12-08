import { useEffect, useState } from 'react';
import { RosConnection } from './RosConnection';
import type { RosClient, RosConnectionState } from './types';

/** Keeps the client connected to rosbridge while mounted and exposes its state. */
export function useRosConnection(client: RosClient, url: string): RosConnectionState {
  const [state, setState] = useState<RosConnectionState>(client.getConnectionState());

  useEffect(() => {
    const unsubscribe = client.onConnectionChange(setState);
    const connection = new RosConnection(client, url);
    connection.start();
    return () => {
      unsubscribe();
      connection.stop();
    };
  }, [client, url]);

  return state;
}
