/** Fixed node and message type names from docs/SPEC.md. Device names come from the ROS graph. */
export const SAFETY_CONTROLLER_NODE = 'safety_controller';

export const MessageTypes = {
  float32: 'std_msgs/msg/Float32',
  float64: 'std_msgs/msg/Float64',
  bool: 'std_msgs/msg/Bool',
  twist: 'geometry_msgs/msg/Twist',
  goalStatusArray: 'action_msgs/msg/GoalStatusArray',
  range: 'sensor_msgs/msg/Range',
  imu: 'sensor_msgs/msg/Imu',
  laserScan: 'sensor_msgs/msg/LaserScan',
  navSatFix: 'sensor_msgs/msg/NavSatFix',
  int32: 'std_msgs/msg/Int32',
  jointState: 'sensor_msgs/msg/JointState',
  odometry: 'nav_msgs/msg/Odometry',
  colorRGBA: 'std_msgs/msg/ColorRGBA',
  string: 'std_msgs/msg/String',
} as const;

/** A float as rosbridge sends it: null where ROS has NaN or ±inf, because JSON has neither. */
export type RosFloat = number | null;

/** std_msgs/Float32; Float64 looks the same. */
export interface Float32Message {
  data: RosFloat;
}

export interface BoolMessage {
  data: boolean;
}

/**
 * sensor_msgs/Range as rosbridge sends it: `range` is null where ROS has ±inf (out of
 * min_range..max_range), because JSON has no infinity.
 */
export interface RangeMessage {
  header: { stamp: { sec: number; nanosec: number }; frame_id: string };
  /** 0 ULTRASOUND, 1 INFRARED. */
  radiation_type: number;
  /** Width of the cone it measures in, in radians. */
  field_of_view: RosFloat;
  min_range: RosFloat;
  max_range: RosFloat;
  range: RosFloat;
}

interface Vector3 {
  x: RosFloat;
  y: RosFloat;
  z: RosFloat;
}

/** sensor_msgs/Imu. Each covariance is a row-major 3×3 matrix. */
export interface ImuMessage {
  header: { stamp: { sec: number; nanosec: number }; frame_id: string };
  orientation: { x: RosFloat; y: RosFloat; z: RosFloat; w: RosFloat };
  orientation_covariance: RosFloat[];
  /** rad/s, in the IMU's own axes. */
  angular_velocity: Vector3;
  angular_velocity_covariance: RosFloat[];
  /** m/s², in the IMU's own axes; at rest, only the push against gravity. */
  linear_acceleration: Vector3;
  linear_acceleration_covariance: RosFloat[];
}

/**
 * sensor_msgs/LaserScan as rosbridge sends it: one range per beam, from angle_min in steps of
 * angle_increment. A range is null where ROS has inf or NaN, because JSON has neither.
 */
export interface LaserScanMessage {
  header: { stamp: { sec: number; nanosec: number }; frame_id: string };
  angle_min: RosFloat;
  angle_max: RosFloat;
  angle_increment: RosFloat;
  time_increment: RosFloat;
  scan_time: RosFloat;
  range_min: RosFloat;
  range_max: RosFloat;
  ranges: RosFloat[];
  intensities: RosFloat[];
}

/**
 * sensor_msgs/NavSatFix as rosbridge sends it. Without a fix the position is NaN in ROS,
 * which arrives as null.
 */
export interface NavSatFixMessage {
  header: { stamp: { sec: number; nanosec: number }; frame_id: string };
  /** status: -1 NO_FIX, 0 FIX, 1 SBAS_FIX, 2 GBAS_FIX. service: a bit per satellite system. */
  status: { status: number; service: number };
  latitude: RosFloat;
  longitude: RosFloat;
  altitude: RosFloat;
  /** m², row major, east-north-up. */
  position_covariance: RosFloat[];
  /** 0 UNKNOWN, 1 APPROXIMATED, 2 DIAGONAL_KNOWN, 3 KNOWN. */
  position_covariance_type: number;
}

/** sensor_msgs/JointState: one entry per joint, at the same index in each list. */
export interface JointStateMessage {
  header: { stamp: { sec: number; nanosec: number }; frame_id: string };
  name: string[];
  /** rad for a joint that turns, m for one that slides. */
  position: RosFloat[];
  velocity: RosFloat[];
  effort: RosFloat[];
}

/** nav_msgs/Odometry: where a base thinks it is (pose, in frame_id) and how it moves (twist, in child_frame_id). */
export interface OdometryMessage {
  header: { stamp: { sec: number; nanosec: number }; frame_id: string };
  child_frame_id: string;
  pose: {
    pose: {
      position: { x: RosFloat; y: RosFloat; z: RosFloat };
      orientation: { x: RosFloat; y: RosFloat; z: RosFloat; w: RosFloat };
    };
    covariance: RosFloat[];
  };
  twist: { twist: TwistMessage; covariance: RosFloat[] };
}

/** std_msgs/ColorRGBA: each channel from 0 to 1. */
export interface ColorRGBAMessage {
  r: RosFloat;
  g: RosFloat;
  b: RosFloat;
  a: RosFloat;
}

export interface StringMessage {
  data: string;
}

export interface TwistMessage {
  linear: { x: RosFloat; y: RosFloat; z: RosFloat };
  angular: { x: RosFloat; y: RosFloat; z: RosFloat };
}

export const ROSBRIDGE_URL = 'ws://localhost:9090';
