"""How long it is since a device last moved on: the time step of everything that moves."""
import time

from rclpy.node import Node


class Stopwatch:
    """Tells a node what time it is, and how many seconds have gone by since it last asked.

    The first time there is no last time, so it says `first` seconds: the period of the timer
    that asks. It never says less than `least` (0 unless told).

    The time it is comes from the clock of the node, for the messages. The seconds do not: the
    system clock can be set between two ticks, by NTP for one, and with a time step that is
    negative or far too long a device moves the wrong way, or past where it was told to stop.
    """

    def __init__(self, node: Node, first: float, least: float = 0.0):
        self._node = node
        self._first = first
        self._least = least
        self._last = None

    def lap(self):
        """Return the time now and the seconds since the lap before."""
        now = time.monotonic()
        seconds = self._first
        if self._last is not None:
            seconds = max(self._least, now - self._last)
        self._last = now
        return self._node.get_clock().now(), seconds

    def restart(self):
        """Forget the last lap, as if the device had just been switched on."""
        self._last = None
