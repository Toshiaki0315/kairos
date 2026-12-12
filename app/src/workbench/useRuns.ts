import { useCallback, useEffect, useState } from 'react';
import { clearanceTopic, diffDriveTopic } from '../ros/devices';
import { MessageTypes, type Float32Message, type OdometryMessage } from '../ros/graph';
import type { RosClient } from '../ros/types';
import { gapSeen, NEW_RUN, poseOf, poseSeen, restart, type Run } from './drivingWorld';

/**
 * What each base did in the driving world since it was last at the start, followed while the
 * world runs, shown or not, so that no hit is missed. Also returns how to start all runs anew.
 */
export function useRuns(client: RosClient, bases: readonly string[], running: boolean): [Record<string, Run>, () => void] {
  const [runs, setRuns] = useState<Record<string, Run>>({});
  const basesKey = running ? bases.join(',') : '';

  useEffect(() => {
    if (basesKey === '') return;
    const update = (base: string, change: (run: Run) => Run) =>
      setRuns((before) => ({ ...before, [base]: change(before[base] ?? NEW_RUN) }));
    const stops = basesKey.split(',').flatMap((base) => [
      client.subscribe<OdometryMessage>(diffDriveTopic(base, 'ground_truth'), MessageTypes.odometry, (message) =>
        update(base, (run) => poseSeen(run, poseOf(message), Date.now())),
      ),
      client.subscribe<OdometryMessage>(diffDriveTopic(base, 'odom'), MessageTypes.odometry, (message) =>
        update(base, (run) => ({ ...run, odom: poseOf(message) })),
      ),
      client.subscribe<Float32Message>(clearanceTopic(base), MessageTypes.float32, (message) =>
        update(base, (run) => gapSeen(run, message.data, Date.now())),
      ),
    ]);
    return () => {
      for (const stop of stops) stop();
      setRuns({});
    };
  }, [basesKey, client]);

  const restartAll = useCallback(() => {
    const now = Date.now();
    setRuns((before) => Object.fromEntries(Object.entries(before).map(([base, run]) => [base, restart(run, now)])));
  }, []);

  return [runs, restartAll];
}
