"""Virtual stepper motor: turns the steps it is sent, and counts them rather than measuring."""
import math

from rcl_interfaces.msg import FloatingPointRange, ParameterDescriptor
import rclpy
from rclpy.node import Node
from sensor_msgs.msg import JointState
from std_msgs.msg import Int32

from kairos_nodes.topics import (
    full_topic_name,
    on_topic_changed,
    reject_invalid_topic,
    TOPIC_PARAMETER,
)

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
        self.add_on_set_parameters_callback(lambda params: reject_invalid_topic(self, params))
        self.add_post_set_parameters_callback(
            lambda params: on_topic_changed(params, self._rewire)
        )
        # Steps counted so far, and where the steps sent so far add up to.
        self._position = 0
        self._target = 0
        # Steps it may take but has not yet: the rate rarely fits a tick exactly.
        self._budget = 0.0
        self._last_tick = None
        self._subscription = None
        self._rewire(self.get_parameter(TOPIC_PARAMETER).value)
        self._joint_states = self.create_publisher(JointState, JOINT_STATES_TOPIC, 10)
        self.create_timer(1.0 / PUBLISH_RATE_HZ, self._step)

    def _rewire(self, topic: str):
        if self._subscription is not None:
            self.destroy_subscription(self._subscription)
        self._subscription = self.create_subscription(
            Int32, full_topic_name(self, topic), self._on_steps, 10
        )

    def _on_steps(self, msg: Int32):
        self._target += msg.data

    def _step(self):
        now = self.get_clock().now()
        dt = 1.0 / PUBLISH_RATE_HZ
        if self._last_tick is not None:
            dt = (now - self._last_tick).nanoseconds / 1e9
        self._last_tick = now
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
    rclpy.init(args=args)
    node = VirtualStepperNode()
    try:
        rclpy.spin(node)
    except KeyboardInterrupt:
        pass
    finally:
        node.destroy_node()
        rclpy.try_shutdown()
