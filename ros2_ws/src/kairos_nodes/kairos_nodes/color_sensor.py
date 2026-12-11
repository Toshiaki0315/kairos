"""Virtual color sensor: tells the color in front of it, or of the light it is wired to."""
from rcl_interfaces.msg import ParameterDescriptor
import rclpy
from rclpy.duration import Duration
from rclpy.node import Node
from std_msgs.msg import ColorRGBA, String

from kairos_nodes.colors import COLOR_PARAMETER, COLORS, nearest_color, reject_unknown_color
from kairos_nodes.topics import (
    full_topic_name,
    on_topic_changed,
    reject_invalid_topic,
    TOPIC_PARAMETER,
)

COLOR_SENSOR_NAMESPACE = '/color_sensors'
DEFAULT_COLOR_SENSOR_NAME = 'eye'
DEFAULT_INPUT_TOPIC = '~/input'
OUTPUT_TOPIC_PARAMETER = 'output_topic'
DEFAULT_OUTPUT_TOPIC = '~/color'
NAME_TOPIC = '~/name'
DEFAULT_COLOR = 'white'
PUBLISH_RATE_HZ = 10.0
# Light older than this has stopped (the LED was removed or rewired): look at the object again.
LIGHT_TIMEOUT = Duration(seconds=0.5)


class ColorSensorNode(Node):
    """Node /color_sensors/<name>: sends the color it sees at 10 Hz.

    It sees the object in front of it, whose color is the `color` parameter (an LED color or
    black). Wiring its input (`topic`) to a light, such as an LED's /leds/<name>/light
    (std_msgs/ColorRGBA), makes it see that light instead, for as long as the light keeps
    coming. It sends the color on `output_topic` (std_msgs/ColorRGBA, /color_sensors/<name>/color
    by default) and the name of the nearest color on /color_sensors/<name>/name (std_msgs/String).
    """

    def __init__(self, name: str = DEFAULT_COLOR_SENSOR_NAME, **kwargs):
        super().__init__(name, namespace=COLOR_SENSOR_NAMESPACE, **kwargs)
        self.declare_parameter(
            COLOR_PARAMETER,
            DEFAULT_COLOR,
            ParameterDescriptor(
                description=f'Color of the object in front of it: {", ".join(COLORS)}'
            ),
        )
        self.declare_parameter(
            TOPIC_PARAMETER,
            DEFAULT_INPUT_TOPIC,
            ParameterDescriptor(description='Input topic: a light (std_msgs/ColorRGBA)'),
        )
        self.declare_parameter(
            OUTPUT_TOPIC_PARAMETER,
            DEFAULT_OUTPUT_TOPIC,
            ParameterDescriptor(description='Output topic'),
        )
        topic_names = (TOPIC_PARAMETER, OUTPUT_TOPIC_PARAMETER)
        self.add_on_set_parameters_callback(lambda params: reject_unknown_color(params, COLORS))
        self.add_on_set_parameters_callback(
            lambda params: reject_invalid_topic(self, params, topic_names)
        )
        self.add_post_set_parameters_callback(
            lambda params: on_topic_changed(params, self._rewire_input)
        )
        self.add_post_set_parameters_callback(
            lambda params: on_topic_changed(params, self._rewire_output, OUTPUT_TOPIC_PARAMETER)
        )
        self._subscription = None
        self._publisher = None
        self._light = None
        self._rewire_input(self.get_parameter(TOPIC_PARAMETER).value)
        self._rewire_output(self.get_parameter(OUTPUT_TOPIC_PARAMETER).value)
        self._name_publisher = self.create_publisher(String, NAME_TOPIC, 10)
        self.create_timer(1.0 / PUBLISH_RATE_HZ, self._publish)

    def _rewire_input(self, topic: str):
        if self._subscription is not None:
            self.destroy_subscription(self._subscription)
        self._light = None
        self._subscription = self.create_subscription(
            ColorRGBA, full_topic_name(self, topic), self._on_light, 10
        )

    def _rewire_output(self, topic: str):
        if self._publisher is not None:
            self.destroy_publisher(self._publisher)
        self._publisher = self.create_publisher(ColorRGBA, full_topic_name(self, topic), 10)

    def _on_light(self, msg: ColorRGBA):
        self._light = ((msg.r, msg.g, msg.b), self.get_clock().now())

    def _seen(self):
        if self._light is not None:
            rgb, received = self._light
            if self.get_clock().now() - received <= LIGHT_TIMEOUT:
                return rgb
        return COLORS[self.get_parameter(COLOR_PARAMETER).value]

    def _publish(self):
        r, g, b = self._seen()
        self._publisher.publish(ColorRGBA(r=r, g=g, b=b, a=1.0))
        self._name_publisher.publish(String(data=nearest_color(r, g, b)))


def main(args=None):
    rclpy.init(args=args)
    node = ColorSensorNode()
    try:
        rclpy.spin(node)
    except KeyboardInterrupt:
        pass
    finally:
        node.destroy_node()
        rclpy.try_shutdown()
