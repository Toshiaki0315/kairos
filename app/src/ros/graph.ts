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

export interface Float32Message {
  data: number;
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
  field_of_view: number;
  min_range: number;
  max_range: number;
  range: number | null;
}

interface Vector3 {
  x: number;
  y: number;
  z: number;
}

/** sensor_msgs/Imu. Each covariance is a row-major 3×3 matrix. */
export interface ImuMessage {
  header: { stamp: { sec: number; nanosec: number }; frame_id: string };
  orientation: { x: number; y: number; z: number; w: number };
  orientation_covariance: number[];
  /** rad/s, in the IMU's own axes. */
  angular_velocity: Vector3;
  angular_velocity_covariance: number[];
  /** m/s², in the IMU's own axes; at rest, only the push against gravity. */
  linear_acceleration: Vector3;
  linear_acceleration_covariance: number[];
}

/**
 * sensor_msgs/LaserScan as rosbridge sends it: one range per beam, from angle_min in steps of
 * angle_increment. A range is null where ROS has inf or NaN, because JSON has neither.
 */
export interface LaserScanMessage {
  header: { stamp: { sec: number; nanosec: number }; frame_id: string };
  angle_min: number;
  angle_max: number;
  angle_increment: number;
  time_increment: number;
  scan_time: number;
  range_min: number;
  range_max: number;
  ranges: (number | null)[];
  intensities: number[];
}

/**
 * sensor_msgs/NavSatFix as rosbridge sends it. Without a fix the position is NaN in ROS,
 * which arrives as null.
 */
export interface NavSatFixMessage {
  header: { stamp: { sec: number; nanosec: number }; frame_id: string };
  /** status: -1 NO_FIX, 0 FIX, 1 SBAS_FIX, 2 GBAS_FIX. service: a bit per satellite system. */
  status: { status: number; service: number };
  latitude: number | null;
  longitude: number | null;
  altitude: number | null;
  /** m², row major, east-north-up. */
  position_covariance: number[];
  /** 0 UNKNOWN, 1 APPROXIMATED, 2 DIAGONAL_KNOWN, 3 KNOWN. */
  position_covariance_type: number;
}

/** sensor_msgs/JointState: one entry per joint, at the same index in each list. */
export interface JointStateMessage {
  header: { stamp: { sec: number; nanosec: number }; frame_id: string };
  name: string[];
  /** rad for a joint that turns, m for one that slides. */
  position: number[];
  velocity: number[];
  effort: number[];
}

/** nav_msgs/Odometry: where a base thinks it is (pose, in frame_id) and how it moves (twist, in child_frame_id). */
export interface OdometryMessage {
  header: { stamp: { sec: number; nanosec: number }; frame_id: string };
  child_frame_id: string;
  pose: {
    pose: {
      position: { x: number; y: number; z: number };
      orientation: { x: number; y: number; z: number; w: number };
    };
    covariance: number[];
  };
  twist: { twist: TwistMessage; covariance: number[] };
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
