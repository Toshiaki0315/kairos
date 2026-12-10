"""Virtual light sensor: publishes the illuminance set from the GUI, like a sensor on a board."""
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
        illuminance = self.get_parameter('illuminance').value
        self._publisher.publish(Float32(data=float(illuminance)))


def main(args=None):
    rclpy.init(args=args)
    node = VirtualLightSensorNode()
    try:
        rclpy.spin(node)
    except KeyboardInterrupt:
        pass
    finally:
        node.destroy_node()
        rclpy.try_shutdown()
