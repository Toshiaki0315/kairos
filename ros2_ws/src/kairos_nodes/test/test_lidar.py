import math

import pytest
from rclpy.node import Node
from rclpy.parameter import Parameter
from ros_helpers import spin_until
from sensor_msgs.msg import LaserScan

from kairos_nodes.lidar import (
    OBSTACLE_RADIUS,
    RANGE_MAX,
    scan_distances,
    VirtualLidarNode,
)

BEAMS = 360


class Probe(Node):
    """Records the LaserScan messages of one topic."""

    def __init__(self, topic='/lidars/top/scan'):
        super().__init__('test_probe')
        self.scans = []
        self.create_subscription(LaserScan, topic, self.scans.append, 10)

    def last(self):
        return self.scans[-1] if self.scans else None


def beam(ranges, degrees):
    """Return the range of the beam pointing `degrees` from the front (angle_min is -180°)."""
    return ranges[(degrees + 180) % BEAMS]


def test_an_empty_room_is_3_m_ahead_and_2_m_to_each_side():
    ranges = scan_distances(obstacle=None)

    assert len(ranges) == BEAMS
    assert math.isclose(beam(ranges, 0), 3.0, rel_tol=1e-6)
    assert math.isclose(beam(ranges, 90), 2.0, rel_tol=1e-6)
    assert math.isclose(beam(ranges, -90), 2.0, rel_tol=1e-6)
    assert math.isclose(beam(ranges, 180), 3.0, rel_tol=1e-6)


def test_the_corners_are_farther_than_it_can_measure():
    ranges = scan_distances(obstacle=None)

    # The walls meet 3.6 m away, beyond range_max (3.5 m).
    far = [d for d in range(-180, 180) if beam(ranges, d) > RANGE_MAX]
    assert far == [-148, -147, -146, -34, -33, -32, 32, 33, 34, 146, 147, 148]


def test_the_obstacle_casts_a_shadow_where_it_stands():
    ranges = scan_distances(obstacle=(math.radians(90), 1.0))

    assert math.isclose(beam(ranges, 90), 1.0 - OBSTACLE_RADIUS, rel_tol=1e-6)
    # A 0.25 m pillar 1 m away hides about ±14° of the wall behind it.
    assert beam(ranges, 100) < 1.0
    assert math.isclose(beam(ranges, 120), 2.0 / math.sin(math.radians(120)), rel_tol=1e-6)
    assert math.isclose(beam(ranges, 0), 3.0, rel_tol=1e-6)


def test_lidar_sends_a_scan_of_360_beams_and_says_how_it_was_taken(ros):
    lidar = ros.add(VirtualLidarNode('top'))
    probe = ros.add(Probe())
    assert lidar.get_fully_qualified_name() == '/lidars/top'

    assert spin_until([lidar, probe], lambda: probe.last() is not None)
    scan = probe.last()
    assert scan.header.frame_id == 'top_laser'
    assert scan.header.stamp.sec > 0 or scan.header.stamp.nanosec > 0
    assert len(scan.ranges) == BEAMS
    assert math.isclose(scan.angle_min, -math.pi, rel_tol=1e-6)
    assert math.isclose(scan.angle_increment, math.radians(1), rel_tol=1e-6)
    assert math.isclose(scan.angle_max, math.pi - math.radians(1), rel_tol=1e-6)
    assert math.isclose(scan.range_min, 0.12, rel_tol=1e-6)
    assert math.isclose(scan.range_max, 3.5, rel_tol=1e-6)
    assert math.isclose(scan.scan_time, 0.1, rel_tol=1e-6)
    assert math.isclose(scan.time_increment, 0.1 / BEAMS, rel_tol=1e-5)
    # The obstacle starts 1 m straight ahead.
    assert math.isclose(beam(scan.ranges, 0), 0.75, rel_tol=1e-5)
    # The corners are past range_max, and read +inf (REP 117).
    assert beam(scan.ranges, 33) == math.inf


def test_lidar_sees_the_obstacle_move(ros):
    lidar = ros.add(VirtualLidarNode('top'))
    probe = ros.add(Probe())

    assert lidar.set_parameters([
        Parameter('obstacle_angle', value=-90.0),
        Parameter('obstacle_distance', value=1.5),
    ])[0].successful

    assert spin_until(
        [lidar, probe],
        lambda: probe.last() is not None
        and math.isclose(beam(probe.last().ranges, -90), 1.25, rel_tol=1e-5),
    )
    assert math.isclose(beam(probe.last().ranges, 0), 3.0, rel_tol=1e-5)


@pytest.mark.parametrize(
    'name, value',
    [
        ('obstacle_angle', 181.0),
        ('obstacle_angle', -181.0),
        ('obstacle_distance', 0.4),
        ('obstacle_distance', 1.6),
        ('topic', 'bad name'),
    ],
)
def test_lidar_rejects_an_obstacle_outside_the_room_and_bad_topics(ros, name, value):
    lidar = ros.add(VirtualLidarNode('top'))

    assert not lidar.set_parameters([Parameter(name, value=value)])[0].successful


def test_lidar_moves_its_output_when_the_topic_changes(ros):
    lidar = ros.add(VirtualLidarNode('top'))
    probe = ros.add(Probe(topic='/scan'))

    assert lidar.set_parameters([Parameter('topic', value='/scan')])[0].successful

    assert spin_until([lidar, probe], lambda: probe.last() is not None)
