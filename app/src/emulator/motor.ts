/** Wheel speed for linear.x = 1.0; the default cruise speed 0.5 is one turn per second. */
export const DEGREES_PER_SECOND_PER_UNIT = 720;

export function advanceAngle(angle: number, linearX: number, dtSeconds: number): number {
  if (linearX === 0) return angle;
  const next = angle + linearX * DEGREES_PER_SECOND_PER_UNIT * dtSeconds;
  return ((next % 360) + 360) % 360;
}

export function describeMotion(linearX: number): string {
  if (linearX > 0) return '前進';
  if (linearX < 0) return '後退';
  return '停止';
}
