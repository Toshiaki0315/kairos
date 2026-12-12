"""What sets real devices apart from ideal ones, kept free of rclpy.

Inertia, noise, delay, and readings that get lost.
"""
from collections import deque
import math
import random

# The most a `max_acceleration` parameter can be, in m/s²; 0 stands for no limit.
MAX_ACCELERATION_LIMIT = 5.0


def change_speed(speed: float, wanted: float, limit: float, dt: float):
    """Return the speed after `dt` seconds of going from `speed` to `wanted`, and how far it got.

    The speed changes by `limit` per second and no faster; at once when `limit` is 0.
    """
    if limit <= 0:
        return wanted, wanted * dt
    needed = abs(wanted - speed) / limit
    if needed >= dt:
        after = speed + math.copysign(limit * dt, wanted - speed)
        return after, (speed + after) / 2.0 * dt
    return wanted, (speed + wanted) / 2.0 * needed + wanted * (dt - needed)


def add_noise(distance: float, deviation: float, rng: random.Random) -> float:
    """Return a distance as a sensor with this standard deviation reads it, never below 0."""
    if deviation <= 0 or not math.isfinite(distance):
        return distance
    return max(0.0, rng.gauss(distance, deviation))


class Dropout:
    """Decides which readings get lost: a given share of them, in gaps of so many at a time.

    Longer gaps come less often, so the share stays what it is. One gap can follow another at
    once, so the longest silence has no limit.
    """

    def __init__(self, rng: random.Random):
        self._random = rng
        self._left = 0

    def loses(self, share: float, readings: int) -> bool:
        """Say whether the next reading gets lost; `share` is from 0 to 1."""
        if share <= 0:
            self._left = 0
            return False
        # A gap under way gets no longer than gaps are now.
        self._left = min(self._left, readings)
        if self._left == 0 and self._random.random() < share / (share + readings * (1 - share)):
            self._left = readings
        if self._left == 0:
            return False
        self._left -= 1
        return True


class DelayLine:
    """Messages on their way: each comes out when it is due, and never before an earlier one."""

    def __init__(self):
        self._waiting = deque()

    @property
    def is_empty(self) -> bool:
        return not self._waiting

    def put(self, message, due: float):
        self._waiting.append((due, message))

    def take(self, now: float) -> list:
        """Remove and return what is due."""
        due = []
        while self._waiting and self._waiting[0][0] <= now:
            due.append(self._waiting.popleft()[1])
        return due

    def clear(self):
        self._waiting.clear()
