"""Virtual thermometer: publishes the temperature set from the GUI, like a sensor on a board."""
from rcl_interfaces.msg import FloatingPointRange, ParameterDescriptor
import rclpy
from rclpy.node import Node
from std_msgs.msg import Float32

from kairos_nodes.topics import (
    full_topic_name,
    on_topic_changed,
    reject_invalid_topic,
    TOPIC_PARAMETER,
)

THERMOMETER_NAMESPACE = '/thermometers'
DEFAULT_THERMOMETER_NAME = 'room'
MIN_TEMPERATURE_C = -20.0
MAX_TEMPERATURE_C = 60.0
DEFAULT_TEMPERATURE_C = 20.0
PUBLISH_RATE_HZ = 10.0
DEFAULT_TOPIC = '~/temperature'


class VirtualThermometerNode(Node):
    """Node /thermometers/<name>: publishes `temperature` on /thermometers/<name>/temperature.

    Values outside -20 to 60 °C are rejected. Setting `topic` moves the output.
    """

    def __init__(self, name: str = DEFAULT_THERMOMETER_NAME, **kwargs):
        super().__init__(name, namespace=THERMOMETER_NAMESPACE, **kwargs)
        self.declare_parameter(
            'temperature',
            DEFAULT_TEMPERATURE_C,
            ParameterDescriptor(
                description='Simulated temperature in °C',
                floating_point_range=[
                    FloatingPointRange(
                        from_value=MIN_TEMPERATURE_C, to_value=MAX_TEMPERATURE_C, step=0.0
                    )
                ],
            ),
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
        self._publisher = self.create_publisher(Float32, full_topic_name(self, topic), 10)

    def _publish(self):
        temperature = self.get_parameter('temperature').value
        self._publisher.publish(Float32(data=float(temperature)))


def main(args=None):
    rclpy.init(args=args)
    node = VirtualThermometerNode()
    try:
        rclpy.spin(node)
    except KeyboardInterrupt:
        pass
    finally:
        node.destroy_node()
        rclpy.try_shutdown()
