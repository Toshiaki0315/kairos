"""How what a sensor measured leaves it: with noise, and some time later."""
import random
import time

from rcl_interfaces.msg import FloatingPointRange, ParameterDescriptor
from rclpy.node import Node

from kairos_nodes.imperfections import add_noise, DelayLine
from kairos_nodes.topics import full_topic_name

MAX_DELAY_S = 1.0
MAX_NOISE_M = 0.2
# How often what is on its way is looked at, so a message comes up to this much later still.
CHECK_PERIOD_S = 0.01


class SensorOutput:
    """The publisher of a sensor node, with its `delay` (s) and `noise` (m) parameters.

    A message says in its header when it was measured, not when it was sent, so whoever gets it
    can tell how old it is. Messages keep their order, and those still on their way are dropped
    when the output moves to another topic.
    """

    def __init__(self, node: Node, message_type):
        self._node = node
        self._message_type = message_type
        self._publisher = None
        self._line = DelayLine()
        self._random = random.Random()
        self._declare('delay', MAX_DELAY_S, 'Time from measuring to sending, in s')
        self._declare('noise', MAX_NOISE_M, 'Standard deviation of the distances, in m')
        # Runs only while something is on its way.
        self._timer = node.create_timer(CHECK_PERIOD_S, self._send_due)
        self._timer.cancel()

    def _declare(self, name: str, most: float, description: str):
        self._node.declare_parameter(
            name,
            0.0,
            ParameterDescriptor(
                description=description,
                floating_point_range=[
                    FloatingPointRange(from_value=0.0, to_value=most, step=0.0)
                ],
            ),
        )

    def rewire(self, topic: str):
        """Send on `topic` from now on."""
        if self._publisher is not None:
            self._node.destroy_publisher(self._publisher)
        self._line.clear()
        self._publisher = self._node.create_publisher(
            self._message_type, full_topic_name(self._node, topic), 10
        )

    def drop_waiting(self):
        """Forget what is still on its way."""
        self._line.clear()

    def with_noise(self, distances: list) -> list:
        deviation = float(self._node.get_parameter('noise').value)
        return [add_noise(distance, deviation, self._random) for distance in distances]

    def send(self, message):
        delay = float(self._node.get_parameter('delay').value)
        if delay <= 0 and self._line.is_empty:
            self._publisher.publish(message)
            return
        if self._line.is_empty:
            self._timer.reset()
        self._line.put(message, due=time.monotonic() + delay)

    def _send_due(self):
        for message in self._line.take(time.monotonic()):
            self._publisher.publish(message)
        if self._line.is_empty:
            self._timer.cancel()
