import { useCallback, useEffect, useMemo, useState } from 'react';
import type { RosClient } from '../ros/types';
import type { Pillar } from './drivingWorld';
import { PillarSync } from './PillarSync';

const READ_MS = 1000;

/**
 * The pillars of the driving world, and a way to change them. They are read again every second
 * while `reading`, as a setup file or the parameter tab can change them too. They are null until
 * they were read: what is set replaces them all, so nothing may be added to a list not known.
 */
export function useWorldPillars(
  client: RosClient,
  reading: boolean,
  onError: (message: string) => void,
): [Pillar[] | null, (next: Pillar[]) => void] {
  const [pillars, setPillars] = useState<Pillar[] | null>(null);
  const sync = useMemo(() => new PillarSync(client, setPillars, onError), [client, onError]);

  useEffect(() => {
    if (!reading) return;
    void sync.read();
    const timer = setInterval(() => void sync.read(), READ_MS);
    return () => {
      clearInterval(timer);
      sync.forget();
    };
  }, [reading, sync]);

  return [pillars, useCallback((next: Pillar[]) => sync.change(next), [sync])];
}
