/** Fixed node and message type names from docs/SPEC.md. Device names come from the ROS graph. */
export const SAFETY_CONTROLLER_NODE = 'safety_controller';

export const MessageTypes = {
  float32: 'std_msgs/msg/Float32',
  bool: 'std_msgs/msg/Bool',
  twist: 'geometry_msgs/msg/Twist',
  goalStatusArray: 'action_msgs/msg/GoalStatusArray',
  colorRGBA: 'std_msgs/msg/ColorRGBA',
  string: 'std_msgs/msg/String',
} as const;

export interface Float32Message {
  data: number;
}

export interface BoolMessage {
  data: boolean;
}

/** std_msgs/ColorRGBA: each channel from 0 to 1. */
export interface ColorRGBAMessage {
  r: number;
  g: number;
  b: number;
  a: number;
}

export interface StringMessage {
  data: string;
}

export interface TwistMessage {
  linear: { x: number; y: number; z: number };
  angular: { x: number; y: number; z: number };
}

export const ROSBRIDGE_URL = 'ws://localhost:9090';
