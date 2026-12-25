"""The timer of a device, which can be moved as if the device had started at another moment."""
from collections.abc import Callable

from rclpy.node import Node

from kairos_nodes.steady import create_steady_timer

NS_PER_S = 1_000_000_000
# A timer with no period at all would fire without end.
SHORTEST_NS = 1_000_000


class Beat:
    """Calls `callback` every `period` seconds, like a timer of the node.

    When the timers of a sensor, a controller and a base fire one after the other decides how
    long it takes from measuring to stopping. It is settled when they start and stays so, hence
    the same run over and over ends at the same place. Shifting the beat is what starting the
    device anew would do.
    """

    def __init__(self, node: Node, period: float, callback: Callable):
        self._period_ns = round(period * NS_PER_S)
        self._callback = callback
        self._timer = create_steady_timer(node, period, self._on_timer)

    def shift(self, by: float):
        """Beat `by` seconds from now, and every period after that."""
        self._set_period(max(SHORTEST_NS, round(by * NS_PER_S)))

    def _set_period(self, period_ns: int):
        self._timer.timer_period_ns = period_ns
        self._timer.reset()

    def _on_timer(self):
        if self._timer.timer_period_ns != self._period_ns:
            self._set_period(self._period_ns)
        self._callback()
