import { NO_VALUE } from '../ros/numbers';

/** Wheel speed for linear.x = 1.0; the default cruise speed 0.5 is one turn per second. */
export const DEGREES_PER_SECOND_PER_UNIT = 720;

export function advanceAngle(angle: number, linearX: number, dtSeconds: number): number {
  if (linearX === 0 || !Number.isFinite(linearX)) return angle;
  const next = angle + linearX * DEGREES_PER_SECOND_PER_UNIT * dtSeconds;
  return ((next % 360) + 360) % 360;
}

export function describeMotion(linearX: number): string {
  if (Number.isNaN(linearX)) return NO_VALUE;
  if (linearX > 0) return '前進';
  if (linearX < 0) return '後退';
  return '停止';
}

/** A motor that hears nothing for this long shows "no signal" and is treated as stopped. */
export const NO_SIGNAL_TIMEOUT_MS = 500;

export function isSignalLost(lastReceivedAt: number | null, now: number, timeoutMs = NO_SIGNAL_TIMEOUT_MS): boolean {
  return lastReceivedAt === null || now - lastReceivedAt > timeoutMs;
}
