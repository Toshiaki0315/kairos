import type { OdometryMessage } from '../ros/graph';
import { orNaN } from '../ros/numbers';

/**
 * The room the diff drives run in (/world) as the app shows it: its pillars, and what each base
 * did in it since it started. The sizes are those of kairos_nodes/world.py.
 */
export const ROOM_HALF_X = 3;
export const ROOM_HALF_Y = 2;
/** A base seen from above is a circle of this radius. */
export const BODY_RADIUS = 0.18;
export const MAX_PILLARS = 8;
export const MIN_PILLAR_RADIUS = 0.05;
export const MAX_PILLAR_RADIUS = 0.5;

/** A round pillar: where its centre is and its radius, in metres. */
export interface Pillar {
  x: number;
  y: number;
  radius: number;
}

export interface Pose {
  x: number;
  y: number;
  yaw: number;
}

/** Where a nav_msgs/Odometry message has its base, or null when some of that is no number. */
export function poseOf({ pose: { pose } }: OdometryMessage): Pose | null {
  const [x, y] = [orNaN(pose.position.x), orNaN(pose.position.y)];
  const yaw = 2 * Math.atan2(orNaN(pose.orientation.z), orNaN(pose.orientation.w));
  return [x, y, yaw].every(Number.isFinite) ? { x, y, yaw } : null;
}

/** Reads the `pillars` parameter: one "x, y, radius" each. */
export function parsePillars(value: unknown): Pillar[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((text) => {
    const parts = String(text).split(',').map(Number);
    if (parts.length !== 3 || !parts.every(Number.isFinite)) return [];
    const [x, y, radius] = parts;
    return [{ x, y, radius }];
  });
}

/** To the centimetre, without a "-0.00". */
const fixed = (value: number) => (Math.round(value * 100) / 100 + 0).toFixed(2);

export function formatPillar({ x, y, radius }: Pillar): string {
  return [x, y, radius].map(fixed).join(', ');
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** The nearest pillar the node takes: in the room, and neither too thin nor too thick. */
export function clampPillar({ x, y, radius }: Pillar): Pillar {
  return {
    x: clamp(x, -ROOM_HALF_X, ROOM_HALF_X),
    y: clamp(y, -ROOM_HALF_Y, ROOM_HALF_Y),
    radius: clamp(radius, MIN_PILLAR_RADIUS, MAX_PILLAR_RADIUS),
  };
}

const NEW_PILLAR_RADIUS = 0.2;
/** Places for a new pillar, away from the middle, where the bases start. */
const PLACES = [1.5, -1.5, 0, 2.4, -2.4].flatMap((x) => (x === 0 ? [1.2, -1.2] : [0, 1.2, -1.2]).map((y) => ({ x, y })));

/** A pillar where no other stands. */
export function newPillar(pillars: Pillar[]): Pillar {
  const isFree = ({ x, y }: { x: number; y: number }) =>
    pillars.every((p) => Math.hypot(p.x - x, p.y - y) > p.radius + NEW_PILLAR_RADIUS);
  return { ...(PLACES.find(isFree) ?? PLACES[0]), radius: NEW_PILLAR_RADIUS };
}

/** What a base did since it was last at the start. */
export interface Run {
  /** Where it really is. */
  truth: Pose | null;
  /** Where its odometry has it. */
  odom: Pose | null;
  /** Where it really was, the newest last. */
  trail: Pose[];
  /** The gap (m) between its edge and the nearest wall or pillar; 0 while it touches one. */
  gap: number | null;
  /** The smallest gap of the run. */
  lowest: number | null;
  /** How many times it ran into something. */
  hits: number;
  /** When the run started, in ms. */
  startedAt: number;
  /** It was put back at the start, and not seen clear of everything since: a contact is still one from before. */
  wasPutBack: boolean;
}

export const NEW_RUN: Run = { truth: null, odom: null, trail: [], gap: null, lowest: null, hits: 0, startedAt: 0, wasPutBack: false };

const TRAIL = 600;
/** A base found at the start this far (m) from where it just was did not drive there. */
const JUMP_M = 0.3;
const AT_START_M = 0.1;
/** Gaps that come this soon (ms) after a run started can still be from before it. */
const SETTLE_MS = 300;

/** The base is back at the start: what it did before does not count any more. */
export function restart(run: Run, now: number): Run {
  return { ...NEW_RUN, truth: run.truth, odom: run.odom, startedAt: now, wasPutBack: true };
}

/** The base is really at `pose` now. */
export function poseSeen(run: Run, pose: Pose, now: number): Run {
  // Seen for the first time, with a gap from before: where it was then did not come, as at the start of a replay.
  const jumped = run.truth === null ? run.gap !== null : Math.hypot(pose.x - run.truth.x, pose.y - run.truth.y) > JUMP_M;
  const current = jumped && Math.hypot(pose.x, pose.y) < AT_START_M ? restart(run, now) : run;
  return { ...current, truth: pose, trail: [...current.trail.slice(1 - TRAIL), pose] };
}

/** /world said how near the base came to something since it last said so. */
export function gapSeen(run: Run, gap: number, now: number): Run {
  if (now - run.startedAt < SETTLE_MS) return run;
  if (run.wasPutBack && gap <= 0) return { ...run, gap };
  const ranInto = gap <= 0 && (run.gap === null || run.gap > 0);
  return { ...run, gap, lowest: Math.min(gap, run.lowest ?? gap), hits: run.hits + (ranInto ? 1 : 0), wasPutBack: false };
}
