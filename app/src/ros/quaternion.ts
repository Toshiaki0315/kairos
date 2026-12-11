export interface Quaternion {
  x: number;
  y: number;
  z: number;
  w: number;
}

const degrees = (radians: number) => (radians * 180) / Math.PI;
/** Nearer than this to ±90° of pitch, roll and yaw turn about the same axis. */
const GIMBAL_LOCK = 1 - 1e-9;

/** Brings an angle in degrees into (-180, 180]. */
function wrap(angle: number): number {
  const turned = degrees(Math.atan2(Math.sin((angle * Math.PI) / 180), Math.cos((angle * Math.PI) / 180)));
  return turned === -180 ? 180 : turned;
}

/**
 * Roll, pitch and yaw in degrees for a quaternion that turns about x, then y, then z
 * (the order kairos_nodes/imu.py builds it in, and the one REP 103 uses).
 * At pitch ±90° roll and yaw turn about the same axis (gimbal lock): roll is then 0 and the
 * whole turn is in yaw.
 */
export function rpyFromQuaternion({ x, y, z, w }: Quaternion): { roll: number; pitch: number; yaw: number } {
  const sinPitch = Math.min(1, Math.max(-1, 2 * (w * y - z * x)));
  if (Math.abs(sinPitch) > GIMBAL_LOCK) {
    return { roll: 0, pitch: Math.sign(sinPitch) * 90, yaw: wrap(degrees(2 * Math.atan2(z, w))) };
  }
  return {
    roll: degrees(Math.atan2(2 * (w * x + y * z), 1 - 2 * (x * x + y * y))),
    pitch: degrees(Math.asin(sinPitch)),
    yaw: degrees(Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z))),
  };
}
