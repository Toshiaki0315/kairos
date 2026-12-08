/** Node, topic and message type names from docs/SPEC.md. */
export const RosNodes = {
  distanceSensor: 'virtual_distance_sensor',
  safetyController: 'safety_controller',
  motor: 'virtual_motor',
} as const;

export const RosTopics = {
  distance: { name: '/sensor/distance', type: 'std_msgs/msg/Float32' },
  cmdVel: { name: '/cmd_vel', type: 'geometry_msgs/msg/Twist' },
} as const;

export interface Float32Message {
  data: number;
}

export interface TwistMessage {
  linear: { x: number; y: number; z: number };
  angular: { x: number; y: number; z: number };
}

export const ROSBRIDGE_URL = 'ws://localhost:9090';
