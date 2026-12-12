"""The delay and the noise of the ultrasonic sensor and the LiDAR, on a base or not."""
import math

import pytest
from rclpy.node import Node
from rclpy.parameter import Parameter
from rclpy.time import Time
from ros_helpers import spin_until
from sensor_msgs.msg import LaserScan, Range

from kairos_nodes.lidar import VirtualLidarNode
from kairos_nodes.ultrasonic import VirtualUltrasonicNode

SENSORS = [
    (VirtualUltrasonicNode, Range, '/ultrasonics/front/range'),
    (VirtualLidarNode, LaserScan, '/lidars/front/scan'),
]


class Probe(Node):
    """Records the messages of one topic, and how old each was when it came (s)."""

    def __init__(self, message_type, topic):
        super().__init__('test_probe')
        self.messages = []
        self.ages = []
        self.create_subscription(message_type, topic, self._on_message, 10)

    def _on_message(self, message):
        self.messages.append(message)
        age = self.get_clock().now() - Time.from_msg(
            message.header.stamp, clock_type=self.get_clock().clock_type
        )
        self.ages.append(age.nanoseconds / 1e9)

    def forget(self):
        self.messages.clear()
        self.ages.clear()


@pytest.mark.parametrize('make, message_type, topic', SENSORS)
def test_messages_come_late_by_the_delay_and_say_when_they_were_measured(
    ros, make, message_type, topic
):
    sensor = ros.add(make('front'))
    probe = ros.add(Probe(message_type, topic))
    nodes = [sensor, probe]
    assert sensor.get_parameter('delay').value == 0.0
    assert spin_until(nodes, lambda: len(probe.ages) >= 5)
    assert min(probe.ages) < 0.05

    assert sensor.set_parameters([Parameter('delay', value=0.3)])[0].successful
    spin_until(nodes, lambda: False, timeout=0.4)
    probe.forget()
    assert spin_until(nodes, lambda: len(probe.ages) >= 10)

    # Late, but as many as before: they overlap on their way.
    assert all(0.3 <= age < 0.45 for age in probe.ages), probe.ages
    stamps = [Time.from_msg(m.header.stamp).nanoseconds for m in probe.messages]
    assert stamps == sorted(stamps)
    assert 0.08 < (stamps[-1] - stamps[0]) / 1e9 / (len(stamps) - 1) < 0.12


def test_what_was_on_its_way_is_dropped_when_the_topic_moves(ros):
    sensor = ros.add(VirtualUltrasonicNode('front', parameter_overrides=[
        Parameter('delay', value=0.5),
    ]))
    probe = ros.add(Probe(Range, '/elsewhere'))
    nodes = [sensor, probe]
    spin_until(nodes, lambda: False, timeout=0.6)

    moved = probe.get_clock().now()
    assert sensor.set_parameters([Parameter('topic', value='/elsewhere')])[0].successful

    assert spin_until(nodes, lambda: len(probe.messages) > 0)
    first = Time.from_msg(probe.messages[0].header.stamp, clock_type=moved.clock_type)
    assert first >= moved


def test_an_ultrasonic_reads_around_the_distance_when_it_has_noise(ros):
    sensor = ros.add(VirtualUltrasonicNode('front'))
    probe = ros.add(Probe(Range, '/ultrasonics/front/range'))
    nodes = [sensor, probe]
    assert sensor.get_parameter('noise').value == 0.0

    assert sensor.set_parameters([Parameter('noise', value=0.05)])[0].successful
    spin_until(nodes, lambda: False, timeout=0.2)
    probe.forget()
    assert spin_until(nodes, lambda: len(probe.messages) >= 30)

    ranges = [m.range for m in probe.messages]
    assert len(set(ranges)) == len(ranges)
    mean = sum(ranges) / len(ranges)
    assert math.isclose(mean, 1.0, abs_tol=0.05)
    assert max(ranges) - min(ranges) > 0.05


def test_every_beam_of_a_lidar_has_its_own_noise_and_the_far_ones_stay_infinite(ros):
    sensor = ros.add(VirtualLidarNode('front', parameter_overrides=[
        Parameter('noise', value=0.02),
    ]))
    exact = ros.add(VirtualLidarNode('exact'))
    noisy_probe = ros.add(Probe(LaserScan, '/lidars/front/scan'))
    exact_probe = ros.add(Probe(LaserScan, '/lidars/exact/scan'))
    assert spin_until(
        [sensor, exact, noisy_probe, exact_probe],
        lambda: noisy_probe.messages and exact_probe.messages,
    )

    errors = [
        a - b
        for a, b in zip(noisy_probe.messages[0].ranges, exact_probe.messages[0].ranges)
        if b < 3.3 and math.isfinite(a)
    ]
    spread = math.sqrt(sum(e * e for e in errors) / len(errors))
    assert len(errors) > 250
    assert math.isclose(spread, 0.02, rel_tol=0.25)
    # The corners are 3.6 m away: some beams next to them are past 3.5 m either way.
    assert noisy_probe.messages[0].ranges[180 + 33] == math.inf


@pytest.mark.parametrize('make, _type, _topic', SENSORS)
@pytest.mark.parametrize('name, value', [
    ('delay', -0.1), ('delay', 1.1), ('noise', -0.01), ('noise', 0.21),
])
def test_a_delay_or_noise_out_of_range_is_refused(ros, make, _type, _topic, name, value):
    sensor = ros.add(make('front'))

    assert not sensor.set_parameters([Parameter(name, value=value)])[0].successful
