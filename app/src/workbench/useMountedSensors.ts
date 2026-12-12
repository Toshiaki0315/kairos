import { useEffect, useState } from 'react';
import { deviceNode, resolveTopic } from '../ros/devices';
import type { RosClient } from '../ros/types';

/** A sensor that is on a base: where it sends, and which way it looks (degrees, left is +). */
export interface MountedSensor {
  kind: 'ultrasonic' | 'lidar';
  name: string;
  base: string;
  topic: string;
  angle: number;
}

const READ_MS = 1000;

async function readMounted(client: RosClient, kind: MountedSensor['kind'], name: string): Promise<MountedSensor | null> {
  const node = deviceNode(kind, name);
  const base = await client.getParameter(node, 'mount');
  if (typeof base !== 'string' || base === '') return null;
  const [topic, angle] = await Promise.all([
    client.getParameter(node, 'topic'),
    kind === 'ultrasonic' ? client.getParameter(node, 'mount_angle') : 0,
  ]);
  return {
    kind,
    name,
    base,
    topic: resolveTopic(node, typeof topic === 'string' ? topic : kind === 'ultrasonic' ? '~/range' : '~/scan'),
    angle: typeof angle === 'number' ? angle : 0,
  };
}

/** The sensors that are on a base, asked of their nodes every second while `reading`. */
export function useMountedSensors(
  client: RosClient,
  ultrasonics: readonly string[],
  lidars: readonly string[],
  reading: boolean,
): MountedSensor[] {
  const [sensors, setSensors] = useState<MountedSensor[]>([]);
  // Keys rather than the lists, so a re-fetched but unchanged graph does not start over.
  const ultrasonicKey = ultrasonics.join(',');
  const lidarKey = lidars.join(',');

  useEffect(() => {
    if (!reading) return;
    let cancelled = false;
    const wanted = [
      ...ultrasonicKey.split(',').map((name) => ['ultrasonic', name] as const),
      ...lidarKey.split(',').map((name) => ['lidar', name] as const),
    ].filter(([, name]) => name !== '');
    const read = async () => {
      // One that is just starting or gone may not answer, and is not drawn then.
      const found = await Promise.all(wanted.map(([kind, name]) => readMounted(client, kind, name).catch(() => null)));
      if (cancelled) return;
      const mounted = found.filter((sensor) => sensor !== null);
      setSensors((before) => (JSON.stringify(before) === JSON.stringify(mounted) ? before : mounted));
    };
    void read();
    const timer = setInterval(() => void read(), READ_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [client, lidarKey, reading, ultrasonicKey]);

  return sensors;
}
