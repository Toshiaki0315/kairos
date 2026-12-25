"""Virtual LED: lights up in its color while the Bool on its input topic is true."""
from rcl_interfaces.msg import ParameterDescriptor
from rclpy.node import Node
from std_msgs.msg import Bool, ColorRGBA

from kairos_nodes.colors import COLOR_PARAMETER, COLORS, LED_COLORS, reject_unknown_color
from kairos_nodes.spin import spin_node
from kairos_nodes.steady import create_steady_timer
from kairos_nodes.topics import RewirableSubscription, TOPIC_PARAMETER

LED_NAMESPACE = '/leds'
DEFAULT_LED_NAME = 'lamp'
DEFAULT_TOPIC = '~/on'
DEFAULT_COLOR = 'red'
# Where it gives off its light, so a color sensor can see it. It does not move on a remap.
LIGHT_TOPIC = '~/light'
PUBLISH_RATE_HZ = 10.0


class VirtualLedNode(Node):
    """Node /leds/<name>: subscribes to /leds/<name>/on and keeps the latest value in `on`.

    Setting `topic` makes it listen to another topic, e.g. a switch's output. The `color`
    parameter (red, blue, green, yellow, orange or white) is the color it lights up in. It sends
    the light it gives off on /leds/<name>/light (std_msgs/ColorRGBA) at 10 Hz: its color while
    on, black while off.
    """

    def __init__(self, name: str = DEFAULT_LED_NAME, **kwargs):
        super().__init__(name, namespace=LED_NAMESPACE, **kwargs)
        self.on = False
        self.declare_parameter(
            TOPIC_PARAMETER, DEFAULT_TOPIC, ParameterDescriptor(description='Input topic')
        )
        self.declare_parameter(
            COLOR_PARAMETER,
            DEFAULT_COLOR,
            ParameterDescriptor(description=f'Color it lights up in: {", ".join(LED_COLORS)}'),
        )
        self.add_on_set_parameters_callback(
            lambda params: reject_unknown_color(params, LED_COLORS)
        )
        self._input = RewirableSubscription(self, Bool, self._on_message)
        self._light = self.create_publisher(ColorRGBA, LIGHT_TOPIC, 10)
        create_steady_timer(self, 1.0 / PUBLISH_RATE_HZ, self._give_off_light)

    def _on_message(self, msg: Bool):
        if msg.data != self.on:
            self.get_logger().info('on' if msg.data else 'off')
        self.on = msg.data

    def _give_off_light(self):
        color = self.get_parameter(COLOR_PARAMETER).value if self.on else 'black'
        r, g, b = COLORS[color]
        self._light.publish(ColorRGBA(r=r, g=g, b=b, a=1.0))


def main(args=None):
    spin_node(VirtualLedNode, args)
