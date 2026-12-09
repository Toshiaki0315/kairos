"""Virtual motor: follows the speed commands sent to it."""
import rclpy
from geometry_msgs.msg import Twist
from rcl_interfaces.msg import ParameterDescriptor
from rclpy.node import Node

from kairos_nodes.topics import TOPIC_PARAMETER, full_topic_name, on_topic_changed, reject_invalid_topic

MOTOR_NAMESPACE = '/motors'
DEFAULT_MOTOR_NAME = 'main'
DEFAULT_TOPIC = '~/cmd_vel'


class VirtualMotorNode(Node):
    """Node /motors/<name>: subscribes to /motors/<name>/cmd_vel and keeps the latest linear.x.

    Setting `topic` makes it listen to another topic (remapping at runtime).
    """

    def __init__(self, name: str = DEFAULT_MOTOR_NAME, **kwargs):
        super().__init__(name, namespace=MOTOR_NAMESPACE, **kwargs)
        self.linear_x = 0.0
        # "~/cmd_vel" expands to /motors/<name>/cmd_vel.
        self.declare_parameter(TOPIC_PARAMETER, DEFAULT_TOPIC, ParameterDescriptor(description='Input topic'))
        self.add_on_set_parameters_callback(lambda params: reject_invalid_topic(self, params))
        self.add_post_set_parameters_callback(lambda params: on_topic_changed(params, self._rewire))
        self._subscription = None
        self._rewire(self.get_parameter(TOPIC_PARAMETER).value)

    def _rewire(self, topic: str):
        if self._subscription is not None:
            self.destroy_subscription(self._subscription)
        self._subscription = self.create_subscription(Twist, full_topic_name(self, topic), self._on_cmd_vel, 10)

    def _on_cmd_vel(self, msg: Twist):
        if msg.linear.x != self.linear_x:
            self.get_logger().info(f'linear.x changed: {self.linear_x:.2f} -> {msg.linear.x:.2f}')
        self.linear_x = msg.linear.x


def main(args=None):
    rclpy.init(args=args)
    node = VirtualMotorNode()
    try:
        rclpy.spin(node)
    except KeyboardInterrupt:
        pass
    finally:
        node.destroy_node()
        rclpy.try_shutdown()
