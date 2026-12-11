import { describe, expect, it } from 'vitest';
import { rpyFromQuaternion } from './quaternion';

const HALF = Math.SQRT1_2;

describe('rpyFromQuaternion', () => {
  it.each([
    [{ x: 0, y: 0, z: 0, w: 1 }, [0, 0, 0]],
    [{ x: HALF, y: 0, z: 0, w: HALF }, [90, 0, 0]],
    [{ x: 0, y: HALF, z: 0, w: HALF }, [0, 90, 0]],
    [{ x: 0, y: 0, z: HALF, w: HALF }, [0, 0, 90]],
    [{ x: 0, y: 0, z: -HALF, w: HALF }, [0, 0, -90]],
  ])('turns %o into roll, pitch and yaw in degrees', (q, [roll, pitch, yaw]) => {
    const rpy = rpyFromQuaternion(q);
    expect(rpy.roll).toBeCloseTo(roll, 6);
    expect(rpy.pitch).toBeCloseTo(pitch, 6);
    expect(rpy.yaw).toBeCloseTo(yaw, 6);
  });

  it('at pitch ±90° (gimbal lock) puts the whole turn about z into yaw, with roll 0', () => {
    // roll 0, pitch 90°, yaw 30°: the same attitude as roll -30°, pitch 90°, yaw 0°.
    const s = Math.sin(Math.PI / 12);
    const c = Math.cos(Math.PI / 12);
    const rpy = rpyFromQuaternion({ x: -HALF * s, y: HALF * c, z: HALF * s, w: HALF * c });
    expect(rpy.roll).toBeCloseTo(0, 6);
    expect(rpy.pitch).toBeCloseTo(90, 6);
    expect(rpy.yaw).toBeCloseTo(30, 6);
  });

  it('undoes a turn about x, then y, then z (what kairos_nodes/imu.py sends)', () => {
    // roll 30°, pitch 20°, yaw 40°, from quaternion_from_rpy.
    const rpy = rpyFromQuaternion({ x: 0.1821, y: 0.2448, z: 0.2831, w: 0.9093 });
    expect(rpy.roll).toBeCloseTo(30, 0);
    expect(rpy.pitch).toBeCloseTo(20, 0);
    expect(rpy.yaw).toBeCloseTo(40, 0);
  });
});
