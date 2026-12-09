"""Virtual distance sensor: publishes the distance set from the GUI slider."""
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
        distance = self.get_parameter('distance').value
        self._publisher.publish(Float32(data=float(distance)))


def main(args=None):
    rclpy.init(args=args)
    node = DistanceSensorNode()
    try:
        rclpy.spin(node)
    except KeyboardInterrupt:
        pass
    finally:
        node.destroy_node()
        rclpy.try_shutdown()
