"""Virtual stepper motor: turns the steps it is sent, and counts them rather than measuring."""
import math

from rcl_interfaces.msg import FloatingPointRange, ParameterDescriptor
from rclpy.node import Node
from sensor_msgs.msg import JointState
from std_msgs.msg import Int32

from kairos_nodes.spin import spin_node
from kairos_nodes.steady import create_steady_timer
from kairos_nodes.stopwatch import Stopwatch
from kairos_nodes.topics import RewirableSubscription, TOPIC_PARAMETER

STEPPER_NAMESPACE = '/steppers'
DEFAULT_STEPPER_NAME = 'table'
DEFAULT_TOPIC = '~/steps'
# Where it says what angle it has counted to. It does not move on a remap.
JOINT_STATES_TOPIC = '~/joint_states'
PUBLISH_RATE_HZ = 10.0
# A common hybrid stepper: 200 steps of 1.8° per revolution.
STEPS_PER_REVOLUTION = 200
STEP_ANGLE = 2 * math.pi / STEPS_PER_REVOLUTION
DEFAULT_STEP_RATE = 100.0
MAX_STEP_RATE = 1000.0


class VirtualStepperNode(Node):
    """Node /steppers/<name>: turns the steps it receives on /steppers/<name>/steps (Int32).

    Each message adds that many steps (negative ones turn back) to those still to turn. It turns
    them one 1.8° step at a time at `step_rate` steps per second. It has no sensor: at 10 Hz it
    sends on /steppers/<name>/joint_states (sensor_msgs/JointState) the angle it has counted to
    and how fast it is stepping, for the joint <name>_joint. Setting `topic` moves the input.
    """

    def __init__(self, name: str = DEFAULT_STEPPER_NAME, **kwargs):
        super().__init__(name, namespace=STEPPER_NAMESPACE, **kwargs)
        self._joint = f'{name}_joint'
        self.declare_parameter(
            'step_rate',
            DEFAULT_STEP_RATE,
            ParameterDescriptor(
                description='How fast it steps, in steps per second',
                floating_point_range=[
                    FloatingPointRange(from_value=1.0, to_value=MAX_STEP_RATE, step=0.0)
                ],
            ),
        )
        self.declare_parameter(
            TOPIC_PARAMETER, DEFAULT_TOPIC, ParameterDescriptor(description='Input topic')
        )
        # Steps counted so far, and where the steps sent so far add up to.
        self._position = 0
        self._target = 0
        # Steps it may take but has not yet: the rate rarely fits a tick exactly.
        self._budget = 0.0
        self._stopwatch = Stopwatch(self, 1.0 / PUBLISH_RATE_HZ)
        self._input = RewirableSubscription(self, Int32, self._on_steps)
        self._joint_states = self.create_publisher(JointState, JOINT_STATES_TOPIC, 10)
        create_steady_timer(self, 1.0 / PUBLISH_RATE_HZ, self._step)

    def _on_steps(self, msg: Int32):
        self._target += msg.data

    def _step(self):
        now, dt = self._stopwatch.lap()
        rate = float(self.get_parameter('step_rate').value)

        remaining = self._target - self._position
        velocity = 0.0
        if remaining == 0:
            self._budget = 0.0
        else:
            self._budget += rate * dt
            steps = min(abs(remaining), int(self._budget))
            self._budget -= steps
            direction = 1 if remaining > 0 else -1
            self._position += direction * steps
            if steps > 0:
                velocity = direction * rate * STEP_ANGLE

        state = JointState()
        state.header.stamp = now.to_msg()
        state.name = [self._joint]
        state.position = [self._position * STEP_ANGLE]
        state.velocity = [velocity]
        self._joint_states.publish(state)


def main(args=None):
    spin_node(VirtualStepperNode, args)
