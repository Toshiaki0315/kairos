import { describe, expect, it } from 'vitest';
import {
  STALE_AFTER_MS,
  applyTfMessage,
  compose,
  frameNames,
  invert,
  lookup,
  pruneStale,
  treeRows,
  type TfMessage,
  type TfTree,
} from './tf';

const EMPTY: TfTree = new Map();
const quarter = Math.PI / 2;

/** A transform as it arrives on /tf: a turn about z by `degrees`, then nothing else. */
function stamped(parent: string, child: string, x: number, y: number, degrees: number) {
  const half = (degrees * Math.PI) / 360;
  return {
    header: { frame_id: parent },
    child_frame_id: child,
    transform: { translation: { x, y, z: 0 }, rotation: { x: 0, y: 0, z: Math.sin(half), w: Math.cos(half) } },
  };
}
const message = (...transforms: ReturnType<typeof stamped>[]): TfMessage => ({ transforms });

/** base -> arm_arm (turned 90 degrees) -> arm_tip (0.1 along the arm). */
const servo = (degrees = 90) =>
  applyTfMessage(EMPTY, message(stamped('base', 'arm_arm', 0, 0, degrees), stamped('arm_arm', 'arm_tip', 0.1, 0, 0)), 0);

const close = (actual: { x: number; y: number; yaw: number } | null, x: number, y: number, yaw: number) => {
  expect(actual).not.toBeNull();
  expect(actual!.x).toBeCloseTo(x, 6);
  expect(actual!.y).toBeCloseTo(y, 6);
  expect(actual!.yaw).toBeCloseTo(yaw, 6);
};

describe('compose / invert', () => {
  it('applies the child transform in the frame of the parent', () => {
    close(compose({ x: 1, y: 0, yaw: quarter }, { x: 2, y: 0, yaw: 0 }), 1, 2, quarter);
  });

  it('undoes a transform', () => {
    const t = { x: 1, y: 2, yaw: 0.7 };
    close(compose(t, invert(t)), 0, 0, 0);
    close(compose(invert(t), t), 0, 0, 0);
  });
});

describe('applyTfMessage', () => {
  it('keeps the newest transform of every child frame, with its parent', () => {
    const tree = applyTfMessage(servo(90), message(stamped('base', 'arm_arm', 0, 0, 30)), 500);

    expect(tree.get('arm_arm')).toMatchObject({ parent: 'base', seenAt: 500 });
    expect(tree.get('arm_arm')!.transform.yaw).toBeCloseTo(Math.PI / 6, 6);
    expect(tree.get('arm_tip')).toMatchObject({ parent: 'arm_arm', seenAt: 0 });
  });

  it('does not change the tree it was given', () => {
    const before = servo();
    applyTfMessage(before, message(stamped('base', 'other', 1, 1, 0)), 1);
    expect([...before.keys()]).toEqual(['arm_arm', 'arm_tip']);
  });

  it('marks frames from /tf_static as fixed, and keeps them however long they are silent', () => {
    const withGripper = applyTfMessage(servo(), message(stamped('arm_tip', 'gripper', 0.05, 0, 0)), 0, true);
    expect(withGripper.get('gripper')).toMatchObject({ parent: 'arm_tip', fixed: true });
    expect(withGripper.get('arm_tip')).toMatchObject({ fixed: false });

    // A fixed frame is sent once; the servo's frames come ten times a second and stop when it goes.
    expect([...pruneStale(withGripper, 60_000).keys()]).toEqual(['gripper']);
  });

  it('leaves out a transform with something that is no number, as tf2 does', () => {
    const broken = stamped('base', 'arm_arm', 0, 0, 30);
    const noPlace = { ...broken, transform: { ...broken.transform, translation: { x: null, y: 0 } } };
    const noTurn = { ...broken, transform: { ...broken.transform, rotation: { x: 0, y: 0, z: null, w: 1 } } };

    const tree = applyTfMessage(servo(90), { transforms: [noPlace, noTurn] }, 500);

    expect(tree.get('arm_arm')).toMatchObject({ seenAt: 0 });
    expect(tree.get('arm_arm')!.transform.yaw).toBeCloseTo(quarter, 6);
  });

  it('reads frame names with or without a leading slash as the same frame', () => {
    const tree = applyTfMessage(EMPTY, message(stamped('/base', '/arm_arm', 0, 0, 0)), 0);
    expect(frameNames(tree)).toEqual(['arm_arm', 'base']);
  });
});

describe('frameNames / treeRows', () => {
  it('lists every frame, the roots included', () => {
    expect(frameNames(servo())).toEqual(['arm_arm', 'arm_tip', 'base']);
    expect(frameNames(EMPTY)).toEqual([]);
  });

  it('lays the tree out parent first, children indented under it, in name order', () => {
    const tree = applyTfMessage(
      servo(),
      message(stamped('base', 'left_arm', 0, 0, 0), stamped('left_arm', 'left_tip', 0.1, 0, 0), stamped('map', 'alone', 0, 0, 0)),
      0,
    );

    expect(treeRows(tree)).toEqual([
      { frame: 'base', depth: 0 },
      { frame: 'arm_arm', depth: 1 },
      { frame: 'arm_tip', depth: 2 },
      { frame: 'left_arm', depth: 1 },
      { frame: 'left_tip', depth: 2 },
      { frame: 'map', depth: 0 },
      { frame: 'alone', depth: 1 },
    ]);
  });
});

describe('lookup', () => {
  it('gives where a frame is, seen from an ancestor', () => {
    // The arm points along +y when turned 90 degrees, so its tip is 0.1 up the y axis.
    close(lookup(servo(90), 'base', 'arm_tip'), 0, 0.1, quarter);
    close(lookup(servo(0), 'base', 'arm_tip'), 0.1, 0, 0);
    close(lookup(servo(180), 'base', 'arm_tip'), -0.1, 0, Math.PI);
  });

  it('gives where an ancestor is, seen from a descendant', () => {
    // From the tip, the base is 0.1 behind along the arm, and turned back by 90 degrees.
    close(lookup(servo(90), 'arm_tip', 'base'), -0.1, 0, -quarter);
  });

  it('goes up one branch and down another', () => {
    const tree = applyTfMessage(
      servo(90),
      message(stamped('base', 'left_arm', 1, 0, 0), stamped('left_arm', 'left_tip', 0.1, 0, 0)),
      0,
    );
    // arm_tip is at (0, 0.1) and left_tip at (1.1, 0) in base; seen from arm_tip's turned axes:
    close(lookup(tree, 'arm_tip', 'left_tip'), -0.1, -1.1, -quarter);
  });

  it('is nothing at all between a frame and itself', () => {
    close(lookup(servo(), 'arm_tip', 'arm_tip'), 0, 0, 0);
  });

  it('keeps the angle between -180 and 180 degrees', () => {
    const tree = applyTfMessage(EMPTY, message(stamped('a', 'b', 0, 0, 170), stamped('b', 'c', 0, 0, 170)), 0);
    close(lookup(tree, 'a', 'c'), 0, 0, (-20 * Math.PI) / 180);
  });

  it('has no answer for an unknown frame or for frames in different trees', () => {
    const tree = applyTfMessage(servo(), message(stamped('map', 'alone', 0, 0, 0)), 0);
    expect(lookup(tree, 'base', 'nowhere')).toBeNull();
    expect(lookup(tree, 'base', 'alone')).toBeNull();
  });

  it('does not hang on frames that name each other as parent', () => {
    const tree = applyTfMessage(EMPTY, message(stamped('a', 'b', 0, 0, 0), stamped('b', 'a', 0, 0, 0)), 0);
    expect(lookup(tree, 'a', 'b')).toBeNull();
    expect(treeRows(tree)).toEqual([]);
  });
});

describe('pruneStale', () => {
  it('drops frames nobody has published for a while, such as those of a removed servo', () => {
    const tree = applyTfMessage(servo(), message(stamped('base', 'left_arm', 0, 0, 0)), 1500);

    const pruned = pruneStale(tree, STALE_AFTER_MS + 1);

    expect(frameNames(pruned)).toEqual(['base', 'left_arm']);
  });

  it('returns the same tree when nothing is stale, so nothing redraws', () => {
    const tree = servo();
    expect(pruneStale(tree, STALE_AFTER_MS)).toBe(tree);
  });
});
