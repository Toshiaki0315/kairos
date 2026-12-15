"""Threshold converter: turns a number into on/off, the processing step between two devices."""
from rcl_interfaces.msg import ParameterDescriptor, SetParametersResult
from rclpy.node import Node
from std_msgs.msg import Bool, Float32

from kairos_nodes.spin import spin_node
from kairos_nodes.topics import RewirablePublisher, RewirableSubscription, TOPIC_PARAMETER

CONVERTER_NAMESPACE = '/converters'
DEFAULT_CONVERTER_NAME = 'threshold'
DEFAULT_INPUT_TOPIC = '~/input'
OUTPUT_TOPIC_PARAMETER = 'output_topic'
DEFAULT_OUTPUT_TOPIC = '~/output'
DEFAULT_THRESHOLD = 30.0
MODE_PARAMETER = 'mode'
# above: true at or above the threshold (hot). below: true at or below it (too close, too dark).
MODES = ('above', 'below')


class ThresholdConverterNode(Node):
    """Node /converters/<name>: Float32 on `topic` -> Bool on `output_topic`.

    Each input message is answered with true when it is at or above `threshold` (`mode` above,
    the default) or at or below it (`mode` below), false otherwise. By default it reads
    /converters/<name>/input and writes /converters/<name>/output, so it does nothing until it
    is wired between, say, a thermometer and an LED.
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
            ParameterDescriptor(description='The value the input is compared with'),
        )
        self.declare_parameter(
            MODE_PARAMETER,
            MODES[0],
            ParameterDescriptor(description='above: true if >= threshold, below: true if <='),
        )
        self.add_on_set_parameters_callback(self._reject_unknown_mode)
        self._last = None
        self._input = RewirableSubscription(self, Float32, self._on_input)
        self._output = RewirablePublisher(self, Bool, OUTPUT_TOPIC_PARAMETER)

    @staticmethod
    def _reject_unknown_mode(params) -> SetParametersResult:
        for param in params:
            if param.name == MODE_PARAMETER and param.value not in MODES:
                return SetParametersResult(
                    successful=False, reason=f'mode must be one of: {", ".join(MODES)}'
                )
        return SetParametersResult(successful=True)

    def _on_input(self, msg: Float32):
        threshold = self.get_parameter('threshold').value
        below = self.get_parameter(MODE_PARAMETER).value == 'below'
        result = msg.data <= threshold if below else msg.data >= threshold
        if result != self._last:
            operator = ('<=' if result else '>') if below else ('>=' if result else '<')
            self.get_logger().info(f'{msg.data:.1f} {operator} {threshold:.1f}')
        self._last = result
        self._output.publish(Bool(data=result))


def main(args=None):
    spin_node(ThresholdConverterNode, args)
