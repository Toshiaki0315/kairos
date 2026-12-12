"""The world the bases drive in: a room with pillars, kept free of rclpy.

It stands for what is physically there. Devices reach it directly, not over a topic, as a wall
is not a topic either: every device runs in the device manager's one process and thread.
"""
from collections.abc import Callable, Iterable
import copy
import math
import random
from typing import NamedTuple, Optional

# The room: 6 m along x by 4 m along y, with the origin in the middle.
ROOM_HALF_X = 3.0
ROOM_HALF_Y = 2.0
# A base seen from above is a circle, wide enough for its wheels (0.3 m apart).
BODY_RADIUS = 0.18
MAX_PILLARS = 8
PILLAR_RADIUS_RANGE = (0.05, 0.5)
# A base moves in pieces no longer than this, so it cannot jump over anything.
STEP_M = 0.01
# How many times the last piece is halved to find where the base touches: 0.01 mm or so.
HALVINGS = 10
# Closer than this counts as touching.
CONTACT_M = 0.001


class Pillar(NamedTuple):
    """A round pillar: where its centre is and its radius, in m."""

    x: float
    y: float
    radius: float


class RunStart(NamedTuple):
    """How one device begins a run: where a base stands (m), and when its next beat comes."""

    x: float
    y: float
    # Part of its period, from 0 up to 1, until its timer fires.
    beat: float


def parse_pillars(texts: Iterable[str]) -> list:
    """Read pillars written as 'x, y, radius' (m); raise ValueError for one that cannot stand."""
    pillars = []
    for text in texts:
        try:
            x, y, radius = (float(part) for part in text.split(','))
        except ValueError:
            raise ValueError(f'pillar {text!r}: write it as "x, y, radius" in m') from None
        # Written so that NaN fails too.
        if not (abs(x) <= ROOM_HALF_X and abs(y) <= ROOM_HALF_Y):
            raise ValueError(f'pillar {text!r}: its centre must be in the room (±3 m by ±2 m)')
        if not PILLAR_RADIUS_RANGE[0] <= radius <= PILLAR_RADIUS_RANGE[1]:
            raise ValueError(f'pillar {text!r}: its radius must be 0.05 to 0.5 m')
        pillars.append(Pillar(x, y, radius))
    if len(pillars) > MAX_PILLARS:
        raise ValueError(f'pillars: no more than {MAX_PILLARS} fit in the room')
    return pillars


def cast_ray(x: float, y: float, angle: float, pillars: Iterable[Pillar]) -> float:
    """Return how far the room's walls or a pillar are from (x, y) along `angle` (rad)."""
    dx, dy = math.cos(angle), math.sin(angle)
    nearest = math.inf
    for half, start, d in ((ROOM_HALF_X, x, dx), (ROOM_HALF_Y, y, dy)):
        if abs(d) > 1e-12:
            nearest = min(nearest, (math.copysign(half, d) - start) / d)
    for pillar in pillars:
        cx, cy = pillar.x - x, pillar.y - y
        outside = cx * cx + cy * cy - pillar.radius ** 2
        if outside <= 0:
            return 0.0
        along = dx * cx + dy * cy
        gap = along * along - outside
        if along > 0 and gap >= 0:
            nearest = min(nearest, along - math.sqrt(gap))
    return max(0.0, nearest)


class World:
    """What is around the bases, and where they really are.

    Until it is built there is nothing: an endless floor, where nothing is in anyone's way.
    """

    def __init__(self):
        self._pillars = None
        self._bodies = {}
        self._lowest = {}
        self._runners = {}

    @property
    def is_built(self) -> bool:
        return self._pillars is not None

    def build(self, pillars: Iterable[Pillar]):
        """Put a room with these pillars around the bases; again with others to move them."""
        self._pillars = list(pillars)

    def clear(self):
        self._pillars = None

    def add_body(self, name: str, pose):
        """Tell where the base `name` is: `pose` (x, y, yaw) is read from now on as it moves."""
        self._bodies[name] = pose
        self._lowest.pop(name, None)

    def remove_body(self, name: str):
        self._bodies.pop(name, None)
        self._lowest.pop(name, None)

    def body(self, name: str) -> Optional[object]:
        return self._bodies.get(name)

    def body_names(self) -> list:
        return sorted(self._bodies)

    def join_runs(self, name: str, begin: Callable):
        """Call `begin` with a RunStart when a run begins; `name` is the node's full name."""
        self._runners[name] = begin

    def leave_runs(self, name: str):
        self._runners.pop(name, None)

    def begin_run(self, spread: float, rng: random.Random):
        """Begin a run: the bases up to `spread` (m) off the origin, and all beats moved.

        Every run is a little different, as it is when someone puts a robot down and turns it on.
        """
        for begin in list(self._runners.values()):
            x, y = rng.uniform(-spread, spread), rng.uniform(-spread, spread)
            begin(RunStart(x, y, rng.random()))

    def ray(self, x: float, y: float, angle: float) -> float:
        """Return how far the nearest thing is from (x, y) along `angle` (rad), or +inf."""
        return cast_ray(x, y, angle, self._pillars) if self.is_built else math.inf

    def clearance(self, x: float, y: float) -> float:
        """Return the gap between the edge of a base at (x, y) and the nearest thing, or +inf.

        Below 0 they overlap.
        """
        if not self.is_built:
            return math.inf
        gaps = [ROOM_HALF_X - abs(x), ROOM_HALF_Y - abs(y)]
        gaps += [math.hypot(p.x - x, p.y - y) - p.radius for p in self._pillars]
        return min(gaps) - BODY_RADIUS

    def drive(self, pose, left: float, right: float):
        """Move a base by how far each wheel went (m), as far as nothing is in its way.

        Where it touches something it is held, but still turns. A move that takes it no deeper
        is always free, so a base can back off, even when a pillar was put on it.
        """
        if not self.is_built:
            pose.advance(left, right)
            return
        pieces = max(1, math.ceil(max(abs(left), abs(right)) / STEP_M))
        for _ in range(pieces):
            self._drive_piece(pose, left / pieces, right / pieces)
            self._note_clearance(pose)

    def _drive_piece(self, pose, left: float, right: float):
        before = self.clearance(pose.x, pose.y)
        moved = self._moved(pose, left, right)
        yaw = moved.yaw
        if not self._is_free(moved, before):
            held, reached = copy.copy(pose), 0.0
            step = 0.5
            for _ in range(HALVINGS):
                part = self._moved(pose, left * (reached + step), right * (reached + step))
                if self._is_free(part, before):
                    held, reached = part, reached + step
                step /= 2
            moved = held
        pose.x, pose.y, pose.yaw = moved.x, moved.y, yaw

    def _is_free(self, pose, before: float) -> bool:
        gap = self.clearance(pose.x, pose.y)
        return gap >= 0 or gap >= before

    @staticmethod
    def _moved(pose, left: float, right: float):
        moved = copy.copy(pose)
        moved.advance(left, right)
        return moved

    def _note_clearance(self, pose):
        for name, body in self._bodies.items():
            if body is pose:
                gap = self.clearance(pose.x, pose.y)
                self._lowest[name] = min(gap, self._lowest.get(name, math.inf))

    def take_lowest_clearance(self, name: str) -> float:
        """Return the smallest gap of the base since this was last asked: 0 when it touched."""
        pose = self._bodies[name]
        gap = min(self.clearance(pose.x, pose.y), self._lowest.pop(name, math.inf))
        return gap if gap >= CONTACT_M else 0.0
