"""Virtual thermometer: publishes the temperature set from the GUI, like a sensor on a board."""
from rcl_interfaces.msg import FloatingPointRange, ParameterDescriptor
from rclpy.node import Node
from std_msgs.msg import Float32

from kairos_nodes.spin import spin_node
from kairos_nodes.steady import create_steady_timer
from kairos_nodes.topics import RewirablePublisher, TOPIC_PARAMETER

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
        self._output = RewirablePublisher(self, Float32)
        create_steady_timer(self, 1.0 / PUBLISH_RATE_HZ, self._publish)

    def _publish(self):
        temperature = self.get_parameter('temperature').value
        self._output.publish(Float32(data=float(temperature)))


def main(args=None):
    spin_node(VirtualThermometerNode, args)
