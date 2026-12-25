"""Virtual brushless (BLDC) motor: a velocity command, and a measured state that lags it."""
import math

from rcl_interfaces.msg import FloatingPointRange, ParameterDescriptor
from rclpy.node import Node
from sensor_msgs.msg import JointState
from std_msgs.msg import Float64

from kairos_nodes.spin import spin_node
from kairos_nodes.steady import create_steady_timer
from kairos_nodes.stopwatch import Stopwatch
from kairos_nodes.topics import RewirableSubscription, TOPIC_PARAMETER

BLDC_MOTOR_NAMESPACE = '/bldc_motors'
DEFAULT_BLDC_MOTOR_NAME = 'wheel'
DEFAULT_TOPIC = '~/command'
# Where it says how fast it turns. It does not move on a remap.
JOINT_STATES_TOPIC = '~/joint_states'
PUBLISH_RATE_HZ = 10.0
# Commands beyond this many rad/s (about 955 rpm) are held to it.
MAX_VELOCITY = 100.0
DEFAULT_MAX_ACCELERATION = 20.0
MAX_ACCELERATION_LIMIT = 500.0


class VirtualBldcMotorNode(Node):
    """Node /bldc_motors/<name>: turns at the velocity commanded on /bldc_motors/<name>/command.

    The command (std_msgs/Float64, rad/s, held to ±100) is what it should do. What it does
    follows no faster than `max_acceleration` rad/s², so for a while the two differ, as in
    ros2_control, where commands and states are separate interfaces. At 10 Hz it sends what it
    measures on /bldc_motors/<name>/joint_states (sensor_msgs/JointState) for the joint
    <name>_joint: the angle it has turned and its velocity. Setting `topic` moves the input.
    """

    def __init__(self, name: str = DEFAULT_BLDC_MOTOR_NAME, **kwargs):
        super().__init__(name, namespace=BLDC_MOTOR_NAMESPACE, **kwargs)
        self._joint = f'{name}_joint'
        self.declare_parameter(
            'max_acceleration',
            DEFAULT_MAX_ACCELERATION,
            ParameterDescriptor(
                description='How fast its velocity may change, in rad/s²',
                floating_point_range=[
                    FloatingPointRange(from_value=1.0, to_value=MAX_ACCELERATION_LIMIT, step=0.0)
                ],
            ),
        )
        self.declare_parameter(
            TOPIC_PARAMETER, DEFAULT_TOPIC, ParameterDescriptor(description='Input topic')
        )
        self._command = 0.0
        self._velocity = 0.0
        self._position = 0.0
        self._stopwatch = Stopwatch(self, 1.0 / PUBLISH_RATE_HZ)
        self._input = RewirableSubscription(self, Float64, self._on_command)
        self._joint_states = self.create_publisher(JointState, JOINT_STATES_TOPIC, 10)
        create_steady_timer(self, 1.0 / PUBLISH_RATE_HZ, self._step)

    def _on_command(self, msg: Float64):
        if not math.isfinite(msg.data):
            return
        self._command = max(-MAX_VELOCITY, min(MAX_VELOCITY, msg.data))

    def _step(self):
        now, dt = self._stopwatch.lap()

        limit = float(self.get_parameter('max_acceleration').value) * dt
        before = self._velocity
        change = max(-limit, min(limit, self._command - before))
        self._velocity = before + change
        self._position += (before + self._velocity) / 2 * dt

        state = JointState()
        state.header.stamp = now.to_msg()
        state.name = [self._joint]
        state.position = [self._position]
        state.velocity = [self._velocity]
        self._joint_states.publish(state)


def main(args=None):
    spin_node(VirtualBldcMotorNode, args)
