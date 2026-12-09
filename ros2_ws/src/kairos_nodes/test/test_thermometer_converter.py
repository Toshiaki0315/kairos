from rclpy.node import Node
from rclpy.parameter import Parameter
from ros_helpers import spin_until
from std_msgs.msg import Bool, Float32

from kairos_nodes.converter import ThresholdConverterNode
from kairos_nodes.thermometer import VirtualThermometerNode


class Probe(Node):
    """Records Float32 and Bool messages, and publishes Float32 on one topic."""

    def __init__(self, floats='/thermometers/room/temperature', bools='/converters/hot/output',
                 send='/converters/hot/input'):
        super().__init__('test_probe')
        self.floats = []
        self.bools = []
        self.create_subscription(Float32, floats, lambda m: self.floats.append(m.data), 10)
        self.create_subscription(Bool, bools, lambda m: self.bools.append(m.data), 10)
        self.publisher = self.create_publisher(Float32, send, 10)

    def send(self, value):
        self.publisher.publish(Float32(data=value))


def test_thermometer_is_named_under_thermometers_and_publishes_its_temperature(ros):
    thermometer = ros.add(VirtualThermometerNode('room'))
    probe = ros.add(Probe())
    assert thermometer.get_fully_qualified_name() == '/thermometers/room'

    assert spin_until([thermometer, probe], lambda: len(probe.floats) >= 2)
    assert set(probe.floats) == {20.0}

    assert thermometer.set_parameters([Parameter('temperature', value=35.0)])[0].successful
    assert spin_until([thermometer, probe], lambda: probe.floats[-1] == 35.0)


def test_thermometer_rejects_temperatures_out_of_range_and_bad_topics(ros):
    thermometer = ros.add(VirtualThermometerNode('room'))

    assert not thermometer.set_parameters([Parameter('temperature', value=61.0)])[0].successful
    assert not thermometer.set_parameters([Parameter('temperature', value=-21.0)])[0].successful
    assert not thermometer.set_parameters([Parameter('topic', value='bad name')])[0].successful


def test_converter_turns_values_at_or_above_its_threshold_into_true(ros):
    converter = ros.add(ThresholdConverterNode('hot'))
    probe = ros.add(Probe())
    nodes = [converter, probe]
    assert converter.get_fully_qualified_name() == '/converters/hot'
    assert converter.get_parameter('threshold').value == 30.0

    def last():
        return probe.bools[-1] if probe.bools else None

    assert spin_until(nodes, lambda: probe.send(29.5) or last() is False)
    assert spin_until(nodes, lambda: probe.send(30.0) or last() is True)

    assert converter.set_parameters([Parameter('threshold', value=40.0)])[0].successful
    assert spin_until(nodes, lambda: probe.send(35.0) or last() is False)


def test_converter_in_below_mode_turns_values_at_or_below_its_threshold_into_true(ros):
    converter = ros.add(ThresholdConverterNode('hot', parameter_overrides=[
        Parameter('mode', value='below'),
        Parameter('threshold', value=20.0),
    ]))
    probe = ros.add(Probe())
    nodes = [converter, probe]

    def last():
        return probe.bools[-1] if probe.bools else None

    assert spin_until(nodes, lambda: probe.send(25.0) or last() is False)
    assert spin_until(nodes, lambda: probe.send(20.0) or last() is True)
    assert spin_until(nodes, lambda: probe.send(5.0) or last() is True)


def test_converter_mode_defaults_to_above_and_rejects_unknown_modes(ros):
    converter = ros.add(ThresholdConverterNode('hot'))
    assert converter.get_parameter('mode').value == 'above'

    result = converter.set_parameters([Parameter('mode', value='sideways')])[0]
    assert not result.successful
    assert 'above' in result.reason and 'below' in result.reason
    assert converter.set_parameters([Parameter('mode', value='below')])[0].successful


def test_converter_input_and_output_can_be_remapped_separately(ros):
    converter = ros.add(ThresholdConverterNode('hot'))
    probe = ros.add(Probe(bools='/alarm', send='/my_temperature'))

    assert converter.set_parameters([
        Parameter('topic', value='/my_temperature'),
        Parameter('output_topic', value='/alarm'),
    ])[0].successful

    assert spin_until([converter, probe], lambda: probe.send(50.0) or probe.bools == [True])
    assert converter.count_subscribers('/converters/hot/input') == 0
    assert converter.count_publishers('/converters/hot/output') == 0
    bad_output = Parameter('output_topic', value='bad name')
    assert not converter.set_parameters([bad_output])[0].successful


def test_thermometer_converter_chain(ros):
    thermometer = ros.add(VirtualThermometerNode('room', parameter_overrides=[
        Parameter('temperature', value=35.0),
    ]))
    converter = ros.add(ThresholdConverterNode('hot', parameter_overrides=[
        Parameter('topic', value='/thermometers/room/temperature'),
    ]))
    probe = ros.add(Probe())

    nodes = [thermometer, converter, probe]
    assert spin_until(nodes, lambda: bool(probe.bools) and probe.bools[-1])
