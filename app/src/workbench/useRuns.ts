import { useCallback, useEffect, useState } from 'react';
import { clearanceTopic, diffDriveTopic } from '../ros/devices';
import { MessageTypes, type Float32Message, type OdometryMessage } from '../ros/graph';
import type { RosClient } from '../ros/types';
import { gapSeen, NEW_RUN, poseOf, poseSeen, restart, type Pose, type Run } from './drivingWorld';

/**
 * What each base did in the driving world since it was last at the start, followed while the
 * world runs, shown or not, so that no hit is missed. Also returns how to start all runs anew.
 * `prefix` goes before the topics, for those of a replayed recording; a new `round` forgets all.
 */
export function useRuns(client: RosClient, bases: readonly string[], running: boolean, prefix = '', round = 0): [Record<string, Run>, () => void] {
  const [runs, setRuns] = useState<Record<string, Run>>({});
  const basesKey = running ? bases.join(',') : '';

  useEffect(() => {
    if (basesKey === '') return;
    const update = (base: string, change: (run: Run) => Run) =>
      setRuns((before) => ({ ...before, [base]: change(before[base] ?? NEW_RUN) }));
    // What is no number is left out: as 0 it would be a hit, or a base back at the start.
    const onPose = (base: string, change: (run: Run, pose: Pose) => Run) => (message: OdometryMessage) => {
      const pose = poseOf(message);
      if (pose !== null) update(base, (run) => change(run, pose));
    };
    const stops = basesKey.split(',').flatMap((base) => [
      client.subscribe<OdometryMessage>(
        prefix + diffDriveTopic(base, 'ground_truth'),
        MessageTypes.odometry,
        onPose(base, (run, pose) => poseSeen(run, pose, Date.now())),
      ),
      client.subscribe<OdometryMessage>(
        prefix + diffDriveTopic(base, 'odom'),
        MessageTypes.odometry,
        onPose(base, (run, odom) => ({ ...run, odom })),
      ),
      client.subscribe<Float32Message>(prefix + clearanceTopic(base), MessageTypes.float32, ({ data: gap }) => {
        if (gap !== null) update(base, (run) => gapSeen(run, gap, Date.now()));
      }),
    ]);
    return () => {
      for (const stop of stops) stop();
      setRuns({});
    };
  }, [basesKey, client, prefix, round]);

  const restartAll = useCallback(() => {
    const now = Date.now();
    setRuns((before) => Object.fromEntries(Object.entries(before).map(([base, run]) => [base, restart(run, now)])));
  }, []);

  return [runs, restartAll];
}
