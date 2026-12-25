"""Virtual push switch: publishes whether it is pressed, like a button on a microcontroller."""
from rcl_interfaces.msg import ParameterDescriptor
from rclpy.node import Node
from std_msgs.msg import Bool

from kairos_nodes.spin import spin_node
from kairos_nodes.steady import create_steady_timer
from kairos_nodes.topics import RewirablePublisher, TOPIC_PARAMETER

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
        self._output = RewirablePublisher(self, Bool)
        create_steady_timer(self, 1.0 / PUBLISH_RATE_HZ, self._publish)

    def _publish(self):
        self._output.publish(Bool(data=bool(self.get_parameter('pressed').value)))


def main(args=None):
    spin_node(VirtualSwitchNode, args)
