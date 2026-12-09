"""Virtual buzzer: sounds while the Bool on its input topic is true."""
from rcl_interfaces.msg import ParameterDescriptor
import rclpy
from rclpy.node import Node
from std_msgs.msg import Bool

from kairos_nodes.topics import (
    full_topic_name,
    on_topic_changed,
    reject_invalid_topic,
    TOPIC_PARAMETER,
)

BUZZER_NAMESPACE = '/buzzers'
DEFAULT_BUZZER_NAME = 'alarm'
DEFAULT_TOPIC = '~/on'


class VirtualBuzzerNode(Node):
    """Node /buzzers/<name>: subscribes to /buzzers/<name>/on and keeps the latest value in `on`.

    Setting `topic` makes it listen to another topic, e.g. a switch or a converter's output.
    """

    def __init__(self, name: str = DEFAULT_BUZZER_NAME, **kwargs):
        super().__init__(name, namespace=BUZZER_NAMESPACE, **kwargs)
        self.on = False
        self.declare_parameter(
            TOPIC_PARAMETER, DEFAULT_TOPIC, ParameterDescriptor(description='Input topic')
        )
        self.add_on_set_parameters_callback(lambda params: reject_invalid_topic(self, params))
        self.add_post_set_parameters_callback(
            lambda params: on_topic_changed(params, self._rewire)
        )
        self._subscription = None
        self._rewire(self.get_parameter(TOPIC_PARAMETER).value)

    def _rewire(self, topic: str):
        if self._subscription is not None:
            self.destroy_subscription(self._subscription)
        self._subscription = self.create_subscription(
            Bool, full_topic_name(self, topic), self._on_message, 10
        )

    def _on_message(self, msg: Bool):
        if msg.data != self.on:
            self.get_logger().info('beep' if msg.data else 'quiet')
        self.on = msg.data


def main(args=None):
    rclpy.init(args=args)
    node = VirtualBuzzerNode()
    try:
        rclpy.spin(node)
    except KeyboardInterrupt:
        pass
    finally:
        node.destroy_node()
        rclpy.try_shutdown()
