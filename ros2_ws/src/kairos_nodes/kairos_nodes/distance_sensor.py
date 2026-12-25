"""Virtual distance sensor: publishes the distance set from the GUI slider."""
from rcl_interfaces.msg import FloatingPointRange, ParameterDescriptor
from rclpy.node import Node
from std_msgs.msg import Float32

from kairos_nodes.spin import spin_node
from kairos_nodes.steady import create_steady_timer
from kairos_nodes.topics import RewirablePublisher, TOPIC_PARAMETER

SENSOR_NAMESPACE = '/sensors'
DEFAULT_SENSOR_NAME = 'front'
MIN_DISTANCE_CM = 0.0
MAX_DISTANCE_CM = 100.0
DEFAULT_DISTANCE_CM = 50.0
PUBLISH_RATE_HZ = 10.0
DEFAULT_TOPIC = '~/distance'


class DistanceSensorNode(Node):
    """Node /sensors/<name>: publishes its `distance` parameter on /sensors/<name>/distance.

    The GUI changes the reading by setting the parameter through
    /sensors/<name>/set_parameters; values outside 0-100 cm are rejected.
    Setting `topic` moves the output to another topic (remapping at runtime).
    """

    def __init__(self, name: str = DEFAULT_SENSOR_NAME, **kwargs):
        super().__init__(name, namespace=SENSOR_NAMESPACE, **kwargs)
        self.declare_parameter(
            'distance',
            DEFAULT_DISTANCE_CM,
            ParameterDescriptor(
                description='Simulated obstacle distance in cm',
                floating_point_range=[
                    FloatingPointRange(
                        from_value=MIN_DISTANCE_CM, to_value=MAX_DISTANCE_CM, step=0.0
                    )
                ],
            ),
        )
        # "~/distance" expands to /sensors/<name>/distance.
        self.declare_parameter(
            TOPIC_PARAMETER, DEFAULT_TOPIC, ParameterDescriptor(description='Output topic')
        )
        self._output = RewirablePublisher(self, Float32)
        create_steady_timer(self, 1.0 / PUBLISH_RATE_HZ, self._publish)

    def _publish(self):
        distance = self.get_parameter('distance').value
        self._output.publish(Float32(data=float(distance)))


def main(args=None):
    spin_node(DistanceSensorNode, args)
