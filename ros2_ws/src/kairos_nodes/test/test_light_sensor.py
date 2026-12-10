from rclpy.node import Node
from rclpy.parameter import Parameter
from ros_helpers import spin_until
from std_msgs.msg import Bool, Float32

from kairos_nodes.converter import ThresholdConverterNode
from kairos_nodes.light_sensor import VirtualLightSensorNode


class Probe(Node):
    """Records Float32 messages from one topic and Bool messages from another."""

    def __init__(
        self, floats='/light_sensors/window/illuminance', bools='/converters/dark/output'
    ):
        super().__init__('test_probe')
        self.floats = []
        self.bools = []
        self.create_subscription(Float32, floats, lambda m: self.floats.append(m.data), 10)
        self.create_subscription(Bool, bools, lambda m: self.bools.append(m.data), 10)


def test_light_sensor_is_named_under_light_sensors_and_publishes_its_illuminance(ros):
    sensor = ros.add(VirtualLightSensorNode('window'))
    probe = ros.add(Probe())
    assert sensor.get_fully_qualified_name() == '/light_sensors/window'

    assert spin_until([sensor, probe], lambda: len(probe.floats) >= 2)
    assert set(probe.floats) == {500.0}

    assert sensor.set_parameters([Parameter('illuminance', value=30.0)])[0].successful
    assert spin_until([sensor, probe], lambda: probe.floats[-1] == 30.0)


def test_light_sensor_rejects_illuminance_out_of_range_and_bad_topics(ros):
    sensor = ros.add(VirtualLightSensorNode('window'))

    assert not sensor.set_parameters([Parameter('illuminance', value=1000.5)])[0].successful
    assert not sensor.set_parameters([Parameter('illuminance', value=-1.0)])[0].successful
    assert not sensor.set_parameters([Parameter('topic', value='bad name')])[0].successful


def test_light_sensor_moves_its_output_when_the_topic_changes(ros):
    sensor = ros.add(VirtualLightSensorNode('window'))
    probe = ros.add(Probe(floats='/my_light'))

    assert sensor.set_parameters([Parameter('topic', value='/my_light')])[0].successful

    assert spin_until([sensor, probe], lambda: len(probe.floats) >= 1)


def test_a_converter_in_below_mode_reports_true_when_it_gets_dark(ros):
    sensor = ros.add(VirtualLightSensorNode('window'))
    converter = ros.add(
        ThresholdConverterNode(
            'dark',
            parameter_overrides=[
                Parameter('topic', value='/light_sensors/window/illuminance'),
                Parameter('mode', value='below'),
                Parameter('threshold', value=100.0),
            ],
        )
    )
    probe = ros.add(Probe())
    nodes = [sensor, converter, probe]

    assert spin_until(nodes, lambda: bool(probe.bools) and probe.bools[-1] is False)

    assert sensor.set_parameters([Parameter('illuminance', value=50.0)])[0].successful
    assert spin_until(nodes, lambda: probe.bools[-1] is True)
