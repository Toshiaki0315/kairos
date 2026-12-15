"""How long it is since a device last moved on: the time step of everything that moves."""
from rclpy.node import Node


class Stopwatch:
    """Tells a node what time it is, and how many seconds have gone by since it last asked.

    The first time there is no last time, so it says `first` seconds: the period of the timer
    that asks. It never says less than `least` (0 unless told), and so never a negative time:
    the system clock can be set back between two ticks, by NTP for one, and with a negative
    time step a device moves the wrong way, or past where it was told to stop.
    """

    def __init__(self, node: Node, first: float, least: float = 0.0):
        self._node = node
        self._first = first
        self._least = least
        self._last = None

    def lap(self):
        """Return the time now and the seconds since the lap before."""
        now = self._node.get_clock().now()
        seconds = self._first
        if self._last is not None:
            seconds = max(self._least, (now - self._last).nanoseconds / 1e9)
        self._last = now
        return now, seconds

    def restart(self):
        """Forget the last lap, as if the device had just been switched on."""
        self._last = None
