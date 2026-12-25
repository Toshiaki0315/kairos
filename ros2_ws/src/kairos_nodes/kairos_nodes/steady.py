"""Timers that go by a clock nobody sets, unlike the system clock."""
from collections.abc import Callable

from rclpy.clock import Clock, ClockType
from rclpy.node import Node
from rclpy.timer import Timer


def create_steady_timer(node: Node, period: float, callback: Callable) -> Timer:
    """Make a timer of `node` that calls `callback` every `period` seconds, whatever happens.

    A timer made by node.create_timer alone goes by the system clock. When that is set back, by
    NTP for one, the timer does not fire until the clock is where it was again, and a watchdog
    that hangs on it does not stop anything until then. To measure how long ago something was,
    use time.monotonic() for the same reason; the time in a message stays the system clock's.
    """
    return node.create_timer(period, callback, clock=Clock(clock_type=ClockType.STEADY_TIME))
