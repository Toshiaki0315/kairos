"""Virtual buzzer: sounds while the Bool on its input topic is true."""
from rcl_interfaces.msg import ParameterDescriptor
from rclpy.node import Node
from std_msgs.msg import Bool

from kairos_nodes.spin import spin_node
from kairos_nodes.topics import RewirableSubscription, TOPIC_PARAMETER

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
        self._input = RewirableSubscription(self, Bool, self._on_message)

    def _on_message(self, msg: Bool):
        if msg.data != self.on:
            self.get_logger().info('beep' if msg.data else 'quiet')
        self.on = msg.data


def main(args=None):
    spin_node(VirtualBuzzerNode, args)
