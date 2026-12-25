"""Virtual motor: follows the speed commands sent to it, and stops when they stop coming."""
import math
import time

from geometry_msgs.msg import Twist
from rcl_interfaces.msg import FloatingPointRange, ParameterDescriptor, SetParametersResult
from rclpy.node import Node
from std_msgs.msg import Float32

from kairos_nodes.imperfections import change_speed, MAX_ACCELERATION_LIMIT
from kairos_nodes.spin import spin_node
from kairos_nodes.steady import create_steady_timer
from kairos_nodes.stopwatch import Stopwatch
from kairos_nodes.topics import full_topic_name, RewirableSubscription, TOPIC_PARAMETER

MOTOR_NAMESPACE = '/motors'
DEFAULT_MOTOR_NAME = 'main'
DEFAULT_TOPIC = '~/cmd_vel'
CMD_TIMEOUT_PARAMETER = 'cmd_timeout'
# Matches the GUI, which shows "信号なし" after 0.5 s without a command.
DEFAULT_CMD_TIMEOUT = 0.5
WATCHDOG_PERIOD_S = 0.05
# The speed the motor really turns at, published like the sensors at 10 Hz.
SPEED_TOPIC = '~/speed'
SPEED_PERIOD_S = 0.1


class VirtualMotorNode(Node):
    """Node /motors/<name>: subscribes to /motors/<name>/cmd_vel and keeps the latest linear.x.

    Setting `topic` makes it listen to another topic (remapping at runtime). When no command
    arrives for `cmd_timeout` seconds it stops by itself (0 turns this off), like a real motor
    driver that must not keep running after its controller has gone away.

    It publishes the speed it really turns at on /motors/<name>/speed (std_msgs/Float32), so
    the difference between what was commanded and what the motor does can be seen. That speed
    follows the command by no more than `max_acceleration` m/s²; 0, the default, is no limit.
    """

    def __init__(self, name: str = DEFAULT_MOTOR_NAME, **kwargs):
        super().__init__(name, namespace=MOTOR_NAMESPACE, **kwargs)
        self.linear_x = 0.0
        # "~/cmd_vel" expands to /motors/<name>/cmd_vel.
        self.declare_parameter(
            TOPIC_PARAMETER, DEFAULT_TOPIC, ParameterDescriptor(description='Input topic')
        )
        self._speed = 0.0
        self._stopwatch = Stopwatch(self, SPEED_PERIOD_S)
        self.declare_parameter(
            'max_acceleration',
            0.0,
            ParameterDescriptor(
                description='How fast its speed may change, in m/s² (0 = no limit)',
                floating_point_range=[
                    FloatingPointRange(from_value=0.0, to_value=MAX_ACCELERATION_LIMIT, step=0.0)
                ],
            ),
        )
        self.declare_parameter(
            CMD_TIMEOUT_PARAMETER,
            DEFAULT_CMD_TIMEOUT,
            ParameterDescriptor(
                description='Seconds without a command before the motor stops (0 = never)'
            ),
        )
        self.add_on_set_parameters_callback(self._reject_negative_timeout)
        self._last_command = None
        self._input = RewirableSubscription(self, Twist, self._on_cmd_vel)
        create_steady_timer(self, WATCHDOG_PERIOD_S, self._watchdog)
        self._speed_publisher = self.create_publisher(
            Float32, full_topic_name(self, SPEED_TOPIC), 10
        )
        create_steady_timer(self, SPEED_PERIOD_S, self._publish_speed)

    @staticmethod
    def _reject_negative_timeout(params) -> SetParametersResult:
        for param in params:
            # "not (value >= 0)" rather than "value < 0", so that NaN is refused too: with it
            # no silence would ever be long enough, and the motor would never stop by itself.
            if param.name == CMD_TIMEOUT_PARAMETER and not (0 <= param.value < math.inf):
                return SetParametersResult(
                    successful=False, reason='cmd_timeout must be 0 or more'
                )
        return SetParametersResult(successful=True)

    def _on_cmd_vel(self, msg: Twist):
        if not math.isfinite(msg.linear.x):
            return  # NaN or infinity is no command, as for the other things that move
        self._last_command = time.monotonic()
        if msg.linear.x != self.linear_x:
            self.get_logger().info(f'linear.x changed: {self.linear_x:.2f} -> {msg.linear.x:.2f}')
        self.linear_x = msg.linear.x

    def _publish_speed(self):
        _, dt = self._stopwatch.lap()
        limit = float(self.get_parameter('max_acceleration').value)
        self._speed, _ = change_speed(self._speed, self.linear_x, limit, dt)
        self._speed_publisher.publish(Float32(data=float(self._speed)))

    def _watchdog(self):
        timeout = self.get_parameter(CMD_TIMEOUT_PARAMETER).value
        if timeout <= 0 or self._last_command is None or self.linear_x == 0.0:
            return
        silent = time.monotonic() - self._last_command
        if silent >= timeout:
            self.get_logger().warning(
                f'no command for {silent:.1f} s: '
                f'stopping (linear.x {self.linear_x:.2f} -> 0.00)'
            )
            self.linear_x = 0.0


def main(args=None):
    spin_node(VirtualMotorNode, args)
