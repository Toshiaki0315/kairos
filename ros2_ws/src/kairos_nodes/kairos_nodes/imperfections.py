"""What sets real devices apart from ideal ones, kept free of rclpy: inertia, noise and delay."""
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
