"""Virtual light sensor: publishes the illuminance set from the GUI, like a sensor on a board."""
from rcl_interfaces.msg import FloatingPointRange, ParameterDescriptor
from rclpy.node import Node
from std_msgs.msg import Float32

from kairos_nodes.spin import spin_node
from kairos_nodes.steady import create_steady_timer
from kairos_nodes.topics import RewirablePublisher, TOPIC_PARAMETER

LIGHT_SENSOR_NAMESPACE = '/light_sensors'
DEFAULT_LIGHT_SENSOR_NAME = 'window'
MIN_ILLUMINANCE_LX = 0.0
MAX_ILLUMINANCE_LX = 1000.0
# About as bright as a well-lit office.
DEFAULT_ILLUMINANCE_LX = 500.0
PUBLISH_RATE_HZ = 10.0
DEFAULT_TOPIC = '~/illuminance'


class VirtualLightSensorNode(Node):
    """Node /light_sensors/<name>: publishes `illuminance` on /light_sensors/<name>/illuminance.

    Values outside 0 to 1000 lx are rejected. Setting `topic` moves the output.
    """

    def __init__(self, name: str = DEFAULT_LIGHT_SENSOR_NAME, **kwargs):
        super().__init__(name, namespace=LIGHT_SENSOR_NAMESPACE, **kwargs)
        self.declare_parameter(
            'illuminance',
            DEFAULT_ILLUMINANCE_LX,
            ParameterDescriptor(
                description='Simulated illuminance in lux',
                floating_point_range=[
                    FloatingPointRange(
                        from_value=MIN_ILLUMINANCE_LX, to_value=MAX_ILLUMINANCE_LX, step=0.0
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
        illuminance = self.get_parameter('illuminance').value
        self._output.publish(Float32(data=float(illuminance)))


def main(args=None):
    spin_node(VirtualLightSensorNode, args)
