import type { RosGraph } from '../ros/rosGraph';

const FLOAT32 = 'std_msgs/msg/Float32';
const TWIST = 'geometry_msgs/msg/Twist';

/** A ROS graph with the given sensors and motors wired through /safety_controller. */
export function deviceGraph(sensors: string[], motors: string[]): RosGraph {
  const sensorTopics = sensors.map((s) => `/sensors/${s}/distance`);
  const motorTopics = motors.map((m) => `/motors/${m}/cmd_vel`);
  return {
    nodes: [
      ...motors.map((m, i) => ({
        name: `/motors/${m}`,
        kind: 'device' as const,
        publishing: [],
        subscribing: [motorTopics[i]],
      })),
      { name: '/safety_controller', kind: 'controller' as const, publishing: motorTopics, subscribing: sensorTopics },
      ...sensors.map((s, i) => ({
        name: `/sensors/${s}`,
        kind: 'device' as const,
        publishing: [sensorTopics[i]],
        subscribing: [],
      })),
    ].sort((a, b) => a.name.localeCompare(b.name)),
    topics: [
      ...sensorTopics.map((name) => ({ name, type: FLOAT32, publishers: 1 })),
      ...motorTopics.map((name) => ({ name, type: TWIST, publishers: 1 })),
    ].sort((a, b) => a.name.localeCompare(b.name)),
    services: [],
    parameterNodes: [],
    actions: [],
    allNodes: [],
    senders: {},
  };
}
