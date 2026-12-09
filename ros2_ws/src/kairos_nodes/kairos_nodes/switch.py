"""Virtual push switch: publishes whether it is pressed, like a button on a microcontroller."""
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

SWITCH_NAMESPACE = '/switches'
DEFAULT_SWITCH_NAME = 'button'
PUBLISH_RATE_HZ = 10.0
DEFAULT_TOPIC = '~/pressed'


class VirtualSwitchNode(Node):
    """Node /switches/<name>: publishes its `pressed` parameter on /switches/<name>/pressed.

    The GUI presses and releases the switch by setting the parameter. Setting `topic` moves
    the output, e.g. to /emergency_stop to make it an emergency stop button.
    """

    def __init__(self, name: str = DEFAULT_SWITCH_NAME, **kwargs):
        super().__init__(name, namespace=SWITCH_NAMESPACE, **kwargs)
        self.declare_parameter(
            'pressed', False, ParameterDescriptor(description='Whether the switch is pressed')
        )
        self.declare_parameter(
            TOPIC_PARAMETER, DEFAULT_TOPIC, ParameterDescriptor(description='Output topic')
        )
        self.add_on_set_parameters_callback(lambda params: reject_invalid_topic(self, params))
        self.add_post_set_parameters_callback(
            lambda params: on_topic_changed(params, self._rewire)
        )
        self._publisher = None
        self._rewire(self.get_parameter(TOPIC_PARAMETER).value)
        self.create_timer(1.0 / PUBLISH_RATE_HZ, self._publish)

    def _rewire(self, topic: str):
        if self._publisher is not None:
            self.destroy_publisher(self._publisher)
        self._publisher = self.create_publisher(Bool, full_topic_name(self, topic), 10)

    def _publish(self):
        self._publisher.publish(Bool(data=bool(self.get_parameter('pressed').value)))


def main(args=None):
    rclpy.init(args=args)
    node = VirtualSwitchNode()
    try:
        rclpy.spin(node)
    except KeyboardInterrupt:
        pass
    finally:
        node.destroy_node()
        rclpy.try_shutdown()
