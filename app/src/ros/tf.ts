import type { RosFloat } from './graph';
import { orNaN } from './numbers';

/**
 * Coordinate frames as tf2 publishes them on /tf, reduced to the plane: KaiRos devices lie on
 * a table, so a transform is a shift (x, y) and a turn about the z axis (yaw).
 */

export const TF_TOPIC = '/tf';
/** Frames that never move are sent once, by each node that has some, on this topic. */
export const TF_STATIC_TOPIC = '/tf_static';
export const TF_MESSAGE_TYPE = 'tf2_msgs/msg/TFMessage';
/** Frames are published at 10 Hz; one that has been silent this long is gone. */
export const STALE_AFTER_MS = 2000;

/** Where a child frame is in its parent: shifted by (x, y) metres, then turned by yaw radians. */
export interface Transform2D {
  x: number;
  y: number;
  yaw: number;
}

export interface TfFrame {
  parent: string;
  transform: Transform2D;
  /** When the transform arrived (milliseconds, the caller's clock). */
  seenAt: number;
  /** From /tf_static: sent once and valid until replaced, so it never goes stale. */
  fixed: boolean;
}

/** The newest transform of every frame, by the frame's name. Root frames have no entry. */
export type TfTree = ReadonlyMap<string, TfFrame>;

/** tf2_msgs/msg/TFMessage as rosbridge delivers it (only the fields used here). */
export interface TfMessage {
  transforms: {
    header: { frame_id: string };
    child_frame_id: string;
    transform: {
      translation: { x: RosFloat; y: RosFloat };
      rotation: { x: RosFloat; y: RosFloat; z: RosFloat; w: RosFloat };
    };
  }[];
}

const IDENTITY: Transform2D = { x: 0, y: 0, yaw: 0 };

/** Brings an angle into (-pi, pi]. */
function wrap(angle: number): number {
  const turned = Math.atan2(Math.sin(angle), Math.cos(angle));
  return turned === -Math.PI ? Math.PI : turned;
}

/** `child` is given in the frame that `parent` places: the result places it where `parent` is given. */
export function compose(parent: Transform2D, child: Transform2D): Transform2D {
  const cos = Math.cos(parent.yaw);
  const sin = Math.sin(parent.yaw);
  return {
    x: parent.x + cos * child.x - sin * child.y,
    y: parent.y + sin * child.x + cos * child.y,
    yaw: wrap(parent.yaw + child.yaw),
  };
}

export function invert(t: Transform2D): Transform2D {
  const cos = Math.cos(t.yaw);
  const sin = Math.sin(t.yaw);
  return { x: -(cos * t.x + sin * t.y), y: sin * t.x - cos * t.y, yaw: wrap(-t.yaw) };
}

const frameId = (name: string) => name.replace(/^\/+/, '');

/** The turn about z in a quaternion. */
function yawOf(q: TfMessage['transforms'][number]['transform']['rotation']): number {
  const [x, y, z, w] = [orNaN(q.x), orNaN(q.y), orNaN(q.z), orNaN(q.w)];
  return Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z));
}

/** Like tf2, it leaves out a transform with something in it that is no number. */
export function applyTfMessage(tree: TfTree, message: TfMessage, now: number, fixed = false): TfTree {
  const next = new Map(tree);
  for (const { header, child_frame_id, transform } of message.transforms) {
    const placed = { x: orNaN(transform.translation.x), y: orNaN(transform.translation.y), yaw: yawOf(transform.rotation) };
    if (!Object.values(placed).every(Number.isFinite)) continue;
    next.set(frameId(child_frame_id), {
      parent: frameId(header.frame_id),
      transform: placed,
      seenAt: now,
      fixed,
    });
  }
  return next;
}

export function pruneStale(tree: TfTree, now: number, maxAgeMs = STALE_AFTER_MS): TfTree {
  const fresh = [...tree].filter(([, frame]) => frame.fixed || now - frame.seenAt <= maxAgeMs);
  return fresh.length === tree.size ? tree : new Map(fresh);
}

/** Every frame in the tree, the roots included, in name order. */
export function frameNames(tree: TfTree): string[] {
  const names = new Set<string>();
  for (const [child, { parent }] of tree) names.add(child).add(parent);
  return [...names].sort();
}

/** The tree as lines to print: a parent, then its children one step deeper, in name order. */
export function treeRows(tree: TfTree): { frame: string; depth: number }[] {
  const children = new Map<string, string[]>();
  for (const [child, { parent }] of tree) children.set(parent, [...(children.get(parent) ?? []), child]);
  const rows: { frame: string; depth: number }[] = [];
  const visit = (frame: string, depth: number) => {
    rows.push({ frame, depth });
    for (const child of (children.get(frame) ?? []).sort()) visit(child, depth + 1);
  };
  for (const root of frameNames(tree).filter((name) => !tree.has(name))) visit(root, 0);
  return rows;
}

/** The root above `frame` and where `frame` is in it; null when the parents go in a circle. */
function fromRoot(tree: TfTree, frame: string): { root: string; transform: Transform2D } | null {
  let transform = IDENTITY;
  let current = frame;
  for (let steps = 0; steps <= tree.size; steps++) {
    const entry = tree.get(current);
    if (!entry) return { root: current, transform };
    transform = compose(entry.transform, transform);
    current = entry.parent;
  }
  return null;
}

/**
 * Where the frame `to` is, seen from the frame `from`: tf2's lookup_transform(from, to).
 * Null when either frame is unknown or no chain of parents joins them.
 */
export function lookup(tree: TfTree, from: string, to: string): Transform2D | null {
  const known = new Set(frameNames(tree));
  if (!known.has(from) || !known.has(to)) return null;
  const source = fromRoot(tree, from);
  const target = fromRoot(tree, to);
  if (!source || !target || source.root !== target.root) return null;
  return compose(invert(source.transform), target.transform);
}

export const toDegrees = (radians: number) => (radians * 180) / Math.PI;
