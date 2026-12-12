"""The sensors on a base: they measure the room from where the base really is."""
import math

import pytest
from rclpy.node import Node
from rclpy.parameter import Parameter
from ros_helpers import spin_until
from sensor_msgs.msg import LaserScan, Range
from tf2_msgs.msg import TFMessage

from kairos_nodes.diff_drive import Pose
from kairos_nodes.lidar import VirtualLidarNode
from kairos_nodes.ultrasonic import VirtualUltrasonicNode
from kairos_nodes.world import BODY_RADIUS, Pillar, World


class Probe(Node):
    """Records what the two sensors and /tf send."""

    def __init__(self):
        super().__init__('test_probe')
        self.ranges = []
        self.scans = []
        self.frames = {}
        self.create_subscription(
            Range, '/ultrasonics/front/range', lambda m: self.ranges.append(m.range), 10
        )
        self.create_subscription(LaserScan, '/lidars/top/scan', self.scans.append, 10)
        self.create_subscription(TFMessage, '/tf', self._on_tf, 10)

    def _on_tf(self, msg):
        for transform in msg.transforms:
            self.frames[transform.child_frame_id] = transform

    def reads(self, distance):
        """Whether the last range is `distance` (m), as near as a float32 can say it."""
        return bool(self.ranges) and math.isclose(self.ranges[-1], distance, rel_tol=1e-5)

    def beam(self, degrees):
        return self.scans[-1].ranges[(degrees + 180) % 360]


def room_with_a_base(*pillars, x=0.0, y=0.0, degrees=0.0):
    world, pose = World(), Pose()
    world.build(pillars)
    pose.x, pose.y, pose.yaw = x, y, math.radians(degrees)
    world.add_body('rover', pose)
    return world, pose


def test_an_ultrasonic_on_a_base_measures_from_its_front_edge_as_it_drives(ros):
    world, pose = room_with_a_base()
    sensor = ros.add(VirtualUltrasonicNode('front', world=world, parameter_overrides=[
        Parameter('mount', value='rover'),
    ]))
    probe = ros.add(Probe())

    assert spin_until([sensor, probe], lambda: probe.reads(3.0 - BODY_RADIUS))
    pose.x = 2.0
    assert spin_until([sensor, probe], lambda: probe.reads(1.0 - BODY_RADIUS))
    # Touching the wall is nearer than it can measure.
    pose.x = 3.0 - BODY_RADIUS
    assert spin_until([sensor, probe], lambda: probe.ranges[-1] == -math.inf)


def test_an_ultrasonic_can_look_to_a_side_of_the_base(ros):
    world, _ = room_with_a_base(y=0.5, degrees=90)
    sensor = ros.add(VirtualUltrasonicNode('front', world=world, parameter_overrides=[
        Parameter('mount', value='rover'), Parameter('mount_angle', value=-90.0),
    ]))
    probe = ros.add(Probe())

    # The base faces +y, so its right is +x.
    assert spin_until([sensor, probe], lambda: probe.reads(3.0 - BODY_RADIUS))


def test_an_ultrasonic_sees_what_is_in_its_cone_and_not_beside_it(ros):
    inside = Pillar(1.0 + BODY_RADIUS, 0.2, 0.1)
    beside = Pillar(1.0 + BODY_RADIUS, 0.4, 0.1)
    world, _ = room_with_a_base(beside)
    sensor = ros.add(VirtualUltrasonicNode('front', world=world, parameter_overrides=[
        Parameter('mount', value='rover'),
    ]))
    probe = ros.add(Probe())

    assert spin_until([sensor, probe], lambda: probe.reads(3.0 - BODY_RADIUS))
    world.build([inside])
    assert spin_until([sensor, probe], lambda: 0.9 < probe.ranges[-1] < 1.0)


def test_a_lidar_on_a_base_scans_from_its_middle_and_turns_with_it(ros):
    world, _ = room_with_a_base(Pillar(1.0, 1.5, 0.25), x=1.0, degrees=90)
    lidar = ros.add(VirtualLidarNode('top', world=world, parameter_overrides=[
        Parameter('mount', value='rover'),
    ]))
    probe = ros.add(Probe())

    assert spin_until([lidar, probe], lambda: len(probe.scans) > 0)
    # Ahead is +y: the pillar. To the right is +x, 2 m away; the left wall is past 3.5 m.
    assert math.isclose(probe.beam(0), 1.25, rel_tol=1e-5)
    assert math.isclose(probe.beam(-90), 2.0, rel_tol=1e-5)
    assert math.isclose(probe.beam(180), 2.0, rel_tol=1e-5)
    assert probe.beam(90) == math.inf


def test_sensors_on_a_base_say_where_they_are_on_it(ros):
    world, _ = room_with_a_base()
    ultrasonic = ros.add(VirtualUltrasonicNode('front', world=world, parameter_overrides=[
        Parameter('mount', value='rover'), Parameter('mount_angle', value=90.0),
    ]))
    lidar = ros.add(VirtualLidarNode('top', world=world, parameter_overrides=[
        Parameter('mount', value='rover'),
    ]))
    probe = ros.add(Probe())

    assert spin_until(
        [ultrasonic, lidar, probe], lambda: {'front_ultrasonic', 'top_laser'} <= set(probe.frames)
    )
    side, top = probe.frames['front_ultrasonic'], probe.frames['top_laser']
    assert side.header.frame_id == top.header.frame_id == 'rover_base_link'
    assert math.isclose(side.transform.translation.x, 0.0, abs_tol=1e-9)
    assert math.isclose(side.transform.translation.y, BODY_RADIUS)
    assert math.isclose(side.transform.rotation.z, math.sin(math.radians(45)))
    assert math.isclose(side.transform.rotation.w, math.cos(math.radians(45)))
    assert (top.transform.translation.x, top.transform.rotation.w) == (0.0, 1.0)


def test_nothing_is_in_reach_where_there_is_no_room(ros):
    world, _ = room_with_a_base()
    world.clear()
    ultrasonic = ros.add(VirtualUltrasonicNode('front', world=world, parameter_overrides=[
        Parameter('mount', value='rover'),
    ]))
    lidar = ros.add(VirtualLidarNode('top', world=world, parameter_overrides=[
        Parameter('mount', value='rover'),
    ]))
    probe = ros.add(Probe())

    assert spin_until([ultrasonic, lidar, probe], lambda: probe.ranges and probe.scans)
    assert probe.ranges[-1] == math.inf
    assert set(probe.scans[-1].ranges) == {math.inf}


def test_sensors_go_quiet_when_their_base_is_gone_and_come_back_with_it(ros):
    world, pose = room_with_a_base()
    ultrasonic = ros.add(VirtualUltrasonicNode('front', world=world, parameter_overrides=[
        Parameter('mount', value='rover'),
    ]))
    lidar = ros.add(VirtualLidarNode('top', world=world, parameter_overrides=[
        Parameter('mount', value='rover'),
    ]))
    probe = ros.add(Probe())
    nodes = [ultrasonic, lidar, probe]
    assert spin_until(nodes, lambda: probe.ranges and probe.scans)

    world.remove_body('rover')
    spin_until(nodes, lambda: False, timeout=0.3)  # lets what was on its way arrive
    before = len(probe.ranges), len(probe.scans)
    spin_until(nodes, lambda: False, timeout=0.5)
    assert (len(probe.ranges), len(probe.scans)) == before

    world.add_body('rover', pose)
    assert spin_until(
        nodes, lambda: len(probe.ranges) > before[0] and len(probe.scans) > before[1]
    )


@pytest.mark.parametrize('make', [VirtualUltrasonicNode, VirtualLidarNode])
def test_a_sensor_sends_on_tf_only_while_it_is_on_a_base(ros, make):
    world, _ = room_with_a_base()
    sensor = ros.add(make('front', world=world))
    assert sensor.count_publishers('/tf') == 0

    assert sensor.set_parameters([Parameter('mount', value='rover')])[0].successful
    assert spin_until([sensor], lambda: sensor.count_publishers('/tf') == 1)

    assert sensor.set_parameters([Parameter('mount', value='')])[0].successful
    assert spin_until([sensor], lambda: sensor.count_publishers('/tf') == 0)


def test_an_ultrasonic_taken_off_measures_its_own_distance_again(ros):
    world, _ = room_with_a_base()
    sensor = ros.add(VirtualUltrasonicNode('front', world=world, parameter_overrides=[
        Parameter('mount', value='rover'),
    ]))
    probe = ros.add(Probe())
    assert spin_until([sensor, probe], lambda: probe.reads(3.0 - BODY_RADIUS))

    assert sensor.set_parameters([Parameter('mount', value='')])[0].successful

    assert spin_until([sensor, probe], lambda: probe.reads(1.0))


@pytest.mark.parametrize('make, name, value', [
    (VirtualUltrasonicNode, 'mount', 'Bad Name'),
    (VirtualLidarNode, 'mount', '/diff_drives/rover'),
    (VirtualUltrasonicNode, 'mount_angle', 181.0),
])
def test_a_mount_that_names_no_base_is_refused(ros, make, name, value):
    sensor = ros.add(make('front'))

    result = sensor.set_parameters([Parameter(name, value=value)])[0]

    assert not result.successful and name in result.reason
