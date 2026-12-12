import { useEffect } from 'react';
import { REPLAY_PREFIX } from '../../electron/ipc';
import type { RosClient } from '../ros/types';

/**
 * Lets a replay go on once it is heard. `ros2 bag play` starts paused and sends only its clock:
 * rosbridge takes up to some seconds to find it, and what it sends before that is lost, which
 * can be all of a short run. Call it after what subscribes to the replayed topics: rosbridge
 * subscribes in this order, so one that is heard on the clock is heard on those too.
 */
export function useReplayStart(client: RosClient, isPlaying: boolean): void {
  useEffect(() => {
    if (!isPlaying) return;
    let isAsked = false;
    return client.subscribe(`${REPLAY_PREFIX}/clock`, 'rosgraph_msgs/msg/Clock', () => {
      if (isAsked) return;
      isAsked = true;
      client.callService('/rosbag2_player/resume', 'rosbag2_interfaces/srv/Resume', {}).catch(() => {
        // The clock goes on, so the next one asks again.
        isAsked = false;
      });
    });
  }, [client, isPlaying]);
}
