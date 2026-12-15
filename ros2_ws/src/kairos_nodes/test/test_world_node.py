import math
import random

from geometry_msgs.msg import Twist
from nav_msgs.msg import Odometry
import pytest
from rclpy.node import Node
from rclpy.parameter import Parameter
from rclpy.time import Time
from ros_helpers import spin_until
from sensor_msgs.msg import Range
from std_msgs.msg import Float32
from std_srvs.srv import Trigger

from kairos_nodes.diff_drive import Pose, VirtualDiffDriveNode
from kairos_nodes.ultrasonic import VirtualUltrasonicNode
from kairos_nodes.world import BODY_RADIUS, Pillar, World
from kairos_nodes.world_node import WorldNode


def pillars(*texts):
    return Parameter('pillars', Parameter.Type.STRING_ARRAY, list(texts))


class Probe(Node):
    """Records the clearance of one base."""

    def __init__(self, name='rover'):
        super().__init__('test_probe')
        self.gaps = []
        self.create_subscription(
            Float32, f'/world/{name}/clearance', lambda m: self.gaps.append(m.data), 10
        )


def test_the_node_builds_the_room_with_one_pillar_ahead(ros):
    world = World()
    node = ros.add(WorldNode(world=world))

    assert node.get_fully_qualified_name() == '/world'
    assert world.is_built
    assert math.isclose(world.ray(0.0, 0.0, 0.0), 1.25)


def test_the_room_goes_when_the_node_does(ros):
    world = World()
    node = ros.add(WorldNode(world=world))

    ros.destroy(node)

    assert not world.is_built


def test_pillars_move_when_the_parameter_changes_and_can_all_go(ros):
    world = World()
    node = ros.add(WorldNode(world=world))

    assert node.set_parameters([pillars('1.0, 0.0, 0.25', '-1.0, 0.0, 0.5')])[0].successful
    assert math.isclose(world.ray(0.0, 0.0, 0.0), 0.75)
    assert math.isclose(world.ray(0.0, 0.0, math.pi), 0.5)

    assert node.set_parameters([pillars()])[0].successful
    assert math.isclose(world.ray(0.0, 0.0, 0.0), 3.0)


@pytest.mark.parametrize('text', ['1.0, 0.0', '9, 0, 0.25', '1, 0, 2'])
def test_bad_pillars_are_refused_and_change_nothing(ros, text):
    world = World()
    node = ros.add(WorldNode(world=world))

    result = node.set_parameters([pillars(text)])[0]

    assert not result.successful and 'pillar' in result.reason
    assert math.isclose(world.ray(0.0, 0.0, 0.0), 1.25)


def test_it_sends_how_near_each_base_came(ros):
    world = World()
    node = ros.add(WorldNode(world=world))
    assert node.set_parameters([pillars()])[0].successful
    probe = ros.add(Probe())
    pose = Pose()
    world.add_body('rover', pose)

    free = 2.0 - BODY_RADIUS
    assert spin_until(
        [node, probe],
        lambda: bool(probe.gaps) and math.isclose(probe.gaps[-1], free, rel_tol=1e-6),
    )

    world.build([Pillar(0.4, 0.0, 0.2)])
    world.drive(pose, 0.1, 0.1)
    world.drive(pose, -0.1, -0.1)
    # Touched and gone between two messages, and still told.
    assert spin_until([node, probe], lambda: 0.0 in probe.gaps)


def test_a_base_that_is_gone_is_told_of_no_more(ros):
    world = World()
    node = ros.add(WorldNode(world=world))
    world.add_body('rover', Pose())
    topic = '/world/rover/clearance'
    assert spin_until([node], lambda: node.count_publishers(topic) == 1)

    world.remove_body('rover')

    assert spin_until([node], lambda: node.count_publishers(topic) == 0)


class Starter(Node):
    """Begins runs, drives the base, and records when things were measured and where it was."""

    def __init__(self):
        super().__init__('test_starter')
        self.client = self.create_client(Trigger, '/world/start_run')
        self.truth, self.odom, self.ranges = [], [], []
        self.create_subscription(
            Odometry, '/diff_drives/rover/ground_truth', self.truth.append, 10
        )
        self.create_subscription(Odometry, '/diff_drives/rover/odom', self.odom.append, 10)
        self.create_subscription(Range, '/ultrasonics/front/range', self.ranges.append, 10)
        self.command = self.create_publisher(Twist, '/diff_drives/rover/cmd_vel', 10)

    def start_run(self, nodes):
        assert self.client.wait_for_service(timeout_sec=2.0)
        future = self.client.call_async(Trigger.Request())
        assert spin_until([*nodes, self], future.done)
        for seen in (self.truth, self.odom, self.ranges):
            seen.clear()
        return future.result()


def phase(message):
    """Return where in the 0.1 s of its sender's period a message was measured, in s."""
    return Time.from_msg(message.header.stamp).nanoseconds / 1e9 % 0.1


def apart(one, other):
    """Return how far two phases are from each other, the short way round."""
    return min(abs(one - other), 0.1 - abs(one - other))


def spread(value):
    return Parameter('start_spread', value=value)


def test_a_run_starts_the_base_at_rest_near_the_middle_and_its_odometry_at_0(ros):
    world = World()
    nodes = [
        ros.add(WorldNode(world=world, rng=random.Random(1))),
        ros.add(VirtualDiffDriveNode('rover', world=world)),
    ]
    assert nodes[0].get_parameter('start_spread').value == 0.03
    starter = ros.add(Starter())
    assert spin_until([*nodes, starter], lambda: starter.command.get_subscription_count() > 0)
    places = []

    for _ in range(4):
        ahead = Twist()
        ahead.linear.x = 0.5
        starter.command.publish(ahead)
        assert spin_until([*nodes, starter], lambda: world.body('rover').x > 0.1)

        assert starter.start_run(nodes).success
        # The last command is at most 0.4 s old here, and would still have driven it.
        assert spin_until([*nodes, starter], lambda: len(starter.truth) >= 3)

        seen = {(m.pose.pose.position.x, m.pose.pose.position.y) for m in starter.truth}
        assert len(seen) == 1, seen
        places += seen
        assert all(m.pose.pose.position.x == 0.0 for m in starter.odom)
        assert all(m.twist.twist.linear.x == 0.0 for m in [*starter.truth, *starter.odom])

    assert len(set(places)) == 4
    assert all(abs(x) <= 0.03 and abs(y) <= 0.03 for x, y in places)

    assert nodes[0].set_parameters([spread(0.0)])[0].successful
    assert starter.start_run(nodes).success
    assert (world.body('rover').x, world.body('rover').y) == (0.0, 0.0)


def test_a_run_moves_the_beats_of_the_base_and_of_the_sensor_on_it(ros):
    world = World()
    nodes = [
        ros.add(WorldNode(world=world)),
        ros.add(VirtualDiffDriveNode('rover', world=world)),
        ros.add(VirtualUltrasonicNode(
            'front', world=world, parameter_overrides=[Parameter('mount', value='rover')]
        )),
    ]
    starter = ros.add(Starter())
    base, sensor, between = [], [], []

    for _ in range(8):
        assert starter.start_run(nodes).success
        assert spin_until([*nodes, starter], lambda: starter.truth and starter.ranges)
        base.append(phase(starter.truth[-1]))
        sensor.append(phase(starter.ranges[-1]))
        between.append((base[-1] - sensor[-1]) % 0.1)

    # Not moved, each would stay within a millisecond or two of where it was.
    for phases in (base, sensor, between):
        assert max(apart(one, phases[0]) for one in phases) > 0.01, phases


def test_a_run_begins_without_what_a_sensor_still_had_on_its_way(ros):
    world = World()
    nodes = [
        ros.add(WorldNode(world=world)),
        ros.add(VirtualDiffDriveNode('rover', world=world)),
        ros.add(VirtualUltrasonicNode('front', world=world, parameter_overrides=[
            Parameter('mount', value='rover'), Parameter('delay', value=0.5),
        ])),
    ]
    starter = ros.add(Starter())
    spin_until([*nodes, starter], lambda: False, timeout=0.6)

    assert starter.start_run(nodes).success
    begun = starter.get_clock().now()
    assert spin_until([*nodes, starter], lambda: len(starter.ranges) > 0)

    first = Time.from_msg(starter.ranges[0].header.stamp, clock_type=begun.clock_type)
    # The answer takes a moment to come, so the run began a little before `begun`.
    assert (begun - first).nanoseconds / 1e9 < 0.1


def test_a_sensor_on_no_base_and_one_that_is_gone_take_no_part(ros):
    world = World()
    node = ros.add(WorldNode(world=world))
    base = ros.add(VirtualDiffDriveNode('rover', world=world))
    loose = ros.add(VirtualUltrasonicNode('front', world=world))
    gone = ros.add(VirtualUltrasonicNode(
        'gone', world=world, parameter_overrides=[Parameter('mount', value='rover')]
    ))
    ros.destroy(gone)
    starter = ros.add(Starter())
    nodes = [node, base, loose]
    assert spin_until([*nodes, starter], lambda: len(starter.ranges) > 0)
    before = phase(starter.ranges[-1])

    for _ in range(4):
        assert starter.start_run(nodes).success
        assert spin_until([*nodes, starter], lambda: len(starter.ranges) > 0)
        assert apart(phase(starter.ranges[-1]), before) < 0.01


def test_a_run_needs_a_base(ros):
    node = ros.add(WorldNode(world=World()))
    starter = ros.add(Starter())

    response = starter.start_run([node])

    assert not response.success and 'diff drive' in response.message


@pytest.mark.parametrize('value', [-0.01, 0.2])
def test_a_spread_out_of_range_is_refused(ros, value):
    node = ros.add(WorldNode(world=World()))

    assert not node.set_parameters([spread(value)])[0].successful
