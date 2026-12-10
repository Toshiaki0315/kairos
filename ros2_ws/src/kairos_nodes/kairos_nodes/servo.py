"""Virtual servo: turns its arm to the angle it receives, within 0 to 180 degrees."""
from rcl_interfaces.msg import ParameterDescriptor
import rclpy
from rclpy.node import Node
from std_msgs.msg import Float32

from kairos_nodes.topics import (
    full_topic_name,
    on_topic_changed,
    reject_invalid_topic,
    TOPIC_PARAMETER,
)

SERVO_NAMESPACE = '/servos'
DEFAULT_SERVO_NAME = 'arm'
DEFAULT_TOPIC = '~/angle'
MIN_ANGLE = 0.0
MAX_ANGLE = 180.0
START_ANGLE = 90.0
# The angle the arm is really at, published like the sensors at 10 Hz.
POSITION_TOPIC = '~/position'
POSITION_PERIOD_S = 0.1


class VirtualServoNode(Node):
    """Node /servos/<name>: subscribes to /servos/<name>/angle and keeps the arm angle in `angle`.

    Like a hobby servo it cannot turn past its end stops: inputs outside 0-180 are clamped, and
    it warns once each time the input leaves that range. Setting `topic` makes it follow another
    Float32 topic, e.g. a distance sensor.

    It publishes the angle its arm is really at on /servos/<name>/position (std_msgs/Float32),
    so the command and the result can be compared. That topic does not move with `topic`.
    """

    def __init__(self, name: str = DEFAULT_SERVO_NAME, **kwargs):
        super().__init__(name, namespace=SERVO_NAMESPACE, **kwargs)
        self.angle = START_ANGLE
        self._out_of_range = False
        self.declare_parameter(
            TOPIC_PARAMETER, DEFAULT_TOPIC, ParameterDescriptor(description='Input topic')
        )
        self.add_on_set_parameters_callback(lambda params: reject_invalid_topic(self, params))
        self.add_post_set_parameters_callback(
            lambda params: on_topic_changed(params, self._rewire)
        )
        self._subscription = None
        self._rewire(self.get_parameter(TOPIC_PARAMETER).value)
        self._position_publisher = self.create_publisher(
            Float32, full_topic_name(self, POSITION_TOPIC), 10
        )
        self.create_timer(POSITION_PERIOD_S, self._publish_position)

    def _rewire(self, topic: str):
        if self._subscription is not None:
            self.destroy_subscription(self._subscription)
        self._subscription = self.create_subscription(
            Float32, full_topic_name(self, topic), self._on_angle, 10
        )

    def _on_angle(self, msg: Float32):
        clamped = min(max(msg.data, MIN_ANGLE), MAX_ANGLE)
        out_of_range = clamped != msg.data
        if out_of_range and not self._out_of_range:
            self.get_logger().warning(
                f'angle {msg.data:.1f} is outside {MIN_ANGLE:.0f}-{MAX_ANGLE:.0f}: '
                f'holding at {clamped:.0f}'
            )
        self._out_of_range = out_of_range
        self.angle = clamped

    def _publish_position(self):
        self._position_publisher.publish(Float32(data=float(self.angle)))


def main(args=None):
    rclpy.init(args=args)
    node = VirtualServoNode()
    try:
        rclpy.spin(node)
    except KeyboardInterrupt:
        pass
    finally:
        node.destroy_node()
        rclpy.try_shutdown()
