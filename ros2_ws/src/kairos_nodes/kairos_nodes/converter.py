"""Threshold converter: turns a number into on/off, the processing step between two devices."""
from rcl_interfaces.msg import ParameterDescriptor
import rclpy
from rclpy.node import Node
from std_msgs.msg import Bool, Float32

from kairos_nodes.topics import (
    full_topic_name,
    on_topic_changed,
    reject_invalid_topic,
    TOPIC_PARAMETER,
)

CONVERTER_NAMESPACE = '/converters'
DEFAULT_CONVERTER_NAME = 'threshold'
DEFAULT_INPUT_TOPIC = '~/input'
OUTPUT_TOPIC_PARAMETER = 'output_topic'
DEFAULT_OUTPUT_TOPIC = '~/output'
DEFAULT_THRESHOLD = 30.0


class ThresholdConverterNode(Node):
    """Node /converters/<name>: Float32 on `topic` -> Bool on `output_topic`.

    Each input message is answered with true when it is at or above `threshold`, false below
    it. By default it reads /converters/<name>/input and writes /converters/<name>/output, so
    it does nothing until it is wired between, say, a thermometer and an LED.
    """

    def __init__(self, name: str = DEFAULT_CONVERTER_NAME, **kwargs):
        super().__init__(name, namespace=CONVERTER_NAMESPACE, **kwargs)
        self.declare_parameter(
            TOPIC_PARAMETER, DEFAULT_INPUT_TOPIC, ParameterDescriptor(description='Input topic')
        )
        self.declare_parameter(
            OUTPUT_TOPIC_PARAMETER,
            DEFAULT_OUTPUT_TOPIC,
            ParameterDescriptor(description='Output topic'),
        )
        self.declare_parameter(
            'threshold',
            DEFAULT_THRESHOLD,
            ParameterDescriptor(description='Inputs at or above this value become true'),
        )
        topic_names = (TOPIC_PARAMETER, OUTPUT_TOPIC_PARAMETER)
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
        self._last = None
        self._rewire_input(self.get_parameter(TOPIC_PARAMETER).value)
        self._rewire_output(self.get_parameter(OUTPUT_TOPIC_PARAMETER).value)

    def _rewire_input(self, topic: str):
        if self._subscription is not None:
            self.destroy_subscription(self._subscription)
        self._subscription = self.create_subscription(
            Float32, full_topic_name(self, topic), self._on_input, 10
        )

    def _rewire_output(self, topic: str):
        if self._publisher is not None:
            self.destroy_publisher(self._publisher)
        self._publisher = self.create_publisher(Bool, full_topic_name(self, topic), 10)

    def _on_input(self, msg: Float32):
        threshold = self.get_parameter('threshold').value
        result = msg.data >= threshold
        if result != self._last:
            self.get_logger().info(f'{msg.data:.1f} {">=" if result else "<"} {threshold:.1f}')
        self._last = result
        self._publisher.publish(Bool(data=result))


def main(args=None):
    rclpy.init(args=args)
    node = ThresholdConverterNode()
    try:
        rclpy.spin(node)
    except KeyboardInterrupt:
        pass
    finally:
        node.destroy_node()
        rclpy.try_shutdown()
