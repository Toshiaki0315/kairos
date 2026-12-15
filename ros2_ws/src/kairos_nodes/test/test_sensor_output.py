"""The delay, noise and dropouts of the ultrasonic sensor and the LiDAR, on a base or not."""
import math
import random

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
        self.topic = topic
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


def readings(message):
    """Return the distances in a Range or a LaserScan."""
    return [message.range] if isinstance(message, Range) else list(message.ranges)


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


# Any seed does: with one, a test sees the same noise and the same dropouts every time.
SEED = 8


def test_an_ultrasonic_reads_around_the_distance_when_it_has_noise(ros):
    sensor = ros.add(VirtualUltrasonicNode('front', rng=random.Random(SEED)))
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


@pytest.mark.parametrize('make, message_type, topic', SENSORS)
def test_sensors_given_the_same_random_numbers_read_the_same_noise(
    ros, make, message_type, topic
):
    noisy = [Parameter('noise', value=0.05)]
    probes = []
    for name in ('front', 'rear'):
        sensor = ros.add(make(name, rng=random.Random(SEED), parameter_overrides=noisy))
        probe = ros.add(Probe(message_type, topic.replace('front', name)))
        # Not spun, the sensor measures nothing until its probe listens: none is missed.
        assert spin_until([probe], lambda: sensor.count_subscribers(probe.topic) > 0)
        assert spin_until([sensor, probe], lambda: len(probe.messages) >= 3)
        probes.append(probe)

    front, rear = ([readings(m) for m in probe.messages[:3]] for probe in probes)
    assert front == rear
    assert front[0] != front[1]


def test_every_beam_of_a_lidar_has_its_own_noise_and_the_far_ones_stay_infinite(ros):
    sensor = ros.add(VirtualLidarNode('front', rng=random.Random(SEED), parameter_overrides=[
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
    ('dropout', -0.1), ('dropout', 1.1), ('dropout_duration', -0.1), ('dropout_duration', 3.1),
    ('dropout_reading', ''), ('dropout_reading', 'near'),
])
def test_a_value_that_is_out_of_range_is_refused(ros, make, _type, _topic, name, value):
    sensor = ros.add(make('front'))

    assert not sensor.set_parameters([Parameter(name, value=value)])[0].successful


def gaps_between(messages):
    """Return the times (s) from one message to the next, by when they were measured."""
    stamps = [Time.from_msg(m.header.stamp).nanoseconds / 1e9 for m in messages]
    return [b - a for a, b in zip(stamps, stamps[1:])]


@pytest.mark.parametrize('make, message_type, topic', SENSORS)
def test_a_dropout_keeps_readings_from_coming_for_as_long_as_told(
    ros, make, message_type, topic
):
    # With these random numbers the second gap is over after 14 readings; left to chance it
    # can take many times that.
    sensor = ros.add(make('front', rng=random.Random(SEED)))
    probe = ros.add(Probe(message_type, topic))
    nodes = [sensor, probe]
    assert sensor.get_parameter('dropout').value == 0.0
    assert sensor.get_parameter('dropout_duration').value == 0.0
    assert sensor.get_parameter('dropout_reading').value == 'none'

    results = sensor.set_parameters([
        Parameter('dropout', value=0.5), Parameter('dropout_duration', value=0.5),
    ])
    assert all(result.successful for result in results)
    probe.forget()
    assert spin_until(
        nodes, lambda: sum(gap > 0.3 for gap in gaps_between(probe.messages)) >= 2, timeout=10.0
    )

    # Five readings in a row at least, so the next one is 0.6 s after the last.
    gaps = gaps_between(probe.messages)
    assert all(gap < 0.2 or gap > 0.5 for gap in gaps), gaps


def test_a_sensor_that_loses_everything_is_silent_until_it_is_mended(ros):
    sensor = ros.add(VirtualUltrasonicNode('front', parameter_overrides=[
        Parameter('dropout', value=1.0), Parameter('dropout_duration', value=3.0),
    ]))
    probe = ros.add(Probe(Range, '/ultrasonics/front/range'))
    nodes = [sensor, probe]
    assert not spin_until(nodes, lambda: len(probe.messages) > 0, timeout=1.0)

    assert sensor.set_parameters([Parameter('dropout', value=0.0)])[0].successful

    assert spin_until(nodes, lambda: len(probe.messages) >= 3, timeout=1.0)


def test_a_lost_echo_can_also_read_as_nothing_there(ros):
    lost = [Parameter('dropout', value=1.0), Parameter('dropout_reading', value='clear')]
    ultrasonic = ros.add(VirtualUltrasonicNode('front', parameter_overrides=lost))
    lidar = ros.add(VirtualLidarNode('front', parameter_overrides=lost))
    ranges = ros.add(Probe(Range, '/ultrasonics/front/range'))
    scans = ros.add(Probe(LaserScan, '/lidars/front/scan'))

    assert spin_until(
        [ultrasonic, lidar, ranges, scans], lambda: ranges.messages and scans.messages
    )

    assert ranges.messages[0].range == math.inf
    assert list(scans.messages[0].ranges) == [math.inf] * 360


def test_readings_get_lost_before_they_are_on_their_way(ros):
    """Switching the dropout off does not bring back what was lost while the delay lasted."""
    sensor = ros.add(VirtualUltrasonicNode('front', parameter_overrides=[
        Parameter('dropout', value=1.0), Parameter('delay', value=0.5),
    ]))
    probe = ros.add(Probe(Range, '/ultrasonics/front/range'))
    nodes = [sensor, probe]
    spin_until(nodes, lambda: False, timeout=0.6)

    mended = probe.get_clock().now()
    assert sensor.set_parameters([Parameter('dropout', value=0.0)])[0].successful

    assert spin_until(nodes, lambda: len(probe.messages) > 0)
    first = Time.from_msg(probe.messages[0].header.stamp, clock_type=mended.clock_type)
    assert first >= mended
