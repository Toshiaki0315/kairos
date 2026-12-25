"""How what a sensor measured leaves it: with noise, some time later, or not at all."""
from collections.abc import Callable
import random
import time

from rcl_interfaces.msg import (
    FloatingPointRange,
    ParameterDescriptor,
    SetParametersResult,
)
from rclpy.node import Node

from kairos_nodes.imperfections import add_noise, DelayLine, Dropout
from kairos_nodes.steady import create_steady_timer
from kairos_nodes.topics import full_topic_name

MAX_DELAY_S = 1.0
MAX_NOISE_M = 0.2
MAX_DROPOUT_S = 3.0
DROPOUT_READING_PARAMETER = 'dropout_reading'
# What comes in place of a lost reading: nothing at all, or one that says nothing is there.
DROPOUT_READINGS = ('none', 'clear')
# How often what is on its way is looked at, so a message comes up to this much later still.
CHECK_PERIOD_S = 0.01


def reject_unknown_reading(params) -> SetParametersResult:
    """on_set_parameters callback: refuse a `dropout_reading` not in DROPOUT_READINGS."""
    for param in params:
        if param.name == DROPOUT_READING_PARAMETER and param.value not in DROPOUT_READINGS:
            return SetParametersResult(
                successful=False,
                reason=f'dropout_reading must be one of: {", ".join(DROPOUT_READINGS)}',
            )
    return SetParametersResult(successful=True)


class SensorOutput:
    """The publisher of a sensor node, with its `delay` (s) and `noise` (m) parameters.

    A message says in its header when it was measured, not when it was sent, so whoever gets it
    can tell how old it is. Messages keep their order, and those still on their way are dropped
    when the output moves to another topic.

    `dropout` (0 to 1) is the share of the messages that get lost, before they are on their way,
    and `dropout_duration` (s) how long each gap is; at 0 they get lost one at a time. With
    `dropout_reading` set to `clear`, a lost message is sent all the same, as one that says
    nothing is there: `see_nothing` makes it that.

    The noise and the dropouts come from `rng`, which a test gives to get the same ones every
    time; without it they differ from one start to the next.
    """

    def __init__(
        self,
        node: Node,
        message_type,
        rate: float,
        see_nothing: Callable[[object], None],
        rng: random.Random = None,
    ):
        self._node = node
        self._message_type = message_type
        self._rate = rate
        self._see_nothing = see_nothing
        self._publisher = None
        self._line = DelayLine()
        self._random = rng if rng is not None else random.Random()
        self._dropout = Dropout(self._random)
        self._declare('delay', MAX_DELAY_S, 'Time from measuring to sending, in s')
        self._declare('noise', MAX_NOISE_M, 'Standard deviation of the distances, in m')
        self._declare('dropout', 1.0, 'Share of the readings that get lost, from 0 to 1')
        self._declare(
            'dropout_duration', MAX_DROPOUT_S, 'How long each gap is, in s; 0 is one reading'
        )
        node.declare_parameter(
            DROPOUT_READING_PARAMETER,
            DROPOUT_READINGS[0],
            ParameterDescriptor(
                description='What comes in place of a lost reading: none, or clear (nothing there)'
            ),
        )
        node.add_on_set_parameters_callback(reject_unknown_reading)
        # Runs only while something is on its way.
        self._timer = create_steady_timer(node, CHECK_PERIOD_S, self._send_due)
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

    def _is_lost(self) -> bool:
        share = float(self._node.get_parameter('dropout').value)
        duration = float(self._node.get_parameter('dropout_duration').value)
        return self._dropout.loses(share, max(1, round(duration * self._rate)))

    def send(self, message):
        if self._is_lost():
            if self._node.get_parameter(DROPOUT_READING_PARAMETER).value != 'clear':
                return
            self._see_nothing(message)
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
