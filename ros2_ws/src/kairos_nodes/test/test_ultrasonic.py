import math

from rclpy.node import Node
from rclpy.parameter import Parameter
from ros_helpers import spin_until
from sensor_msgs.msg import Range

from kairos_nodes.ultrasonic import VirtualUltrasonicNode


class Probe(Node):
    """Records the Range messages of one topic."""

    def __init__(self, topic='/ultrasonics/front/range'):
        super().__init__('test_probe')
        self.ranges = []
        self.create_subscription(Range, topic, self.ranges.append, 10)


def test_ultrasonic_is_named_under_ultrasonics_and_says_how_it_measures(ros):
    sensor = ros.add(VirtualUltrasonicNode('front'))
    probe = ros.add(Probe())
    assert sensor.get_fully_qualified_name() == '/ultrasonics/front'

    assert spin_until([sensor, probe], lambda: len(probe.ranges) >= 2)
    message = probe.ranges[-1]
    assert message.range == 1.0
    # Range carries how the value was measured, not only the value (REP 117).
    assert message.radiation_type == Range.ULTRASOUND
    assert math.isclose(message.field_of_view, math.radians(15), rel_tol=1e-6)
    assert math.isclose(message.min_range, 0.02, rel_tol=1e-6)
    assert math.isclose(message.max_range, 4.0, rel_tol=1e-6)
    assert message.header.frame_id == 'front_ultrasonic'
    assert message.header.stamp.sec > 0 or message.header.stamp.nanosec > 0


def test_ultrasonic_sends_infinity_outside_what_it_can_measure(ros):
    sensor = ros.add(VirtualUltrasonicNode('front'))
    probe = ros.add(Probe())

    assert sensor.set_parameters([Parameter('distance', value=0.35)])[0].successful
    # range is a float32, so 0.35 comes back as the nearest float32.
    assert spin_until(
        [sensor, probe],
        lambda: bool(probe.ranges) and math.isclose(probe.ranges[-1].range, 0.35, rel_tol=1e-6),
    )

    # Farther than max_range: nothing came back, which REP 117 writes as +inf.
    assert sensor.set_parameters([Parameter('distance', value=4.5)])[0].successful
    assert spin_until([sensor, probe], lambda: probe.ranges[-1].range == math.inf)

    # Nearer than min_range: too close to measure, -inf.
    assert sensor.set_parameters([Parameter('distance', value=0.01)])[0].successful
    assert spin_until([sensor, probe], lambda: probe.ranges[-1].range == -math.inf)


def test_ultrasonic_rejects_distances_out_of_range_and_bad_topics(ros):
    sensor = ros.add(VirtualUltrasonicNode('front'))

    assert not sensor.set_parameters([Parameter('distance', value=5.5)])[0].successful
    assert not sensor.set_parameters([Parameter('distance', value=-0.1)])[0].successful
    assert not sensor.set_parameters([Parameter('topic', value='bad name')])[0].successful


def test_ultrasonic_moves_its_output_when_the_topic_changes(ros):
    sensor = ros.add(VirtualUltrasonicNode('front'))
    probe = ros.add(Probe(topic='/my_range'))

    assert sensor.set_parameters([Parameter('topic', value='/my_range')])[0].successful

    assert spin_until([sensor, probe], lambda: len(probe.ranges) >= 1)
