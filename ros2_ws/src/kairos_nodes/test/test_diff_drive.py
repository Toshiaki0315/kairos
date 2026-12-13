import math

from geometry_msgs.msg import Twist
from nav_msgs.msg import Odometry
import pytest
from rclpy.node import Node
from rclpy.parameter import Parameter
from ros_helpers import spin_until
from sensor_msgs.msg import JointState
from std_srvs.srv import Trigger
from tf2_msgs.msg import TFMessage

from kairos_nodes.diff_drive import (
    CMD_VEL_TIMEOUT,
    MAX_ANGULAR,
    MAX_LINEAR,
    VirtualDiffDriveNode,
    WHEEL_RADIUS_M,
    WHEEL_SEPARATION_M,
)
from kairos_nodes.world import BODY_RADIUS, Pillar, World


def yaw(pose):
    return 2.0 * math.atan2(pose.orientation.z, pose.orientation.w)


class Probe(Node):
    """Keeps sending a velocity command like a teleop, and records what the base sends."""

    def __init__(self, cmd_vel='/diff_drives/rover/cmd_vel'):
        super().__init__('test_probe')
        self.odom = []
        self.truth = []
        self.joints = []
        self.frames = {}
        self.create_subscription(Odometry, '/diff_drives/rover/odom', self.odom.append, 10)
        self.create_subscription(
            Odometry, '/diff_drives/rover/ground_truth', self.truth.append, 10
        )
        self.create_subscription(
            JointState, '/diff_drives/rover/joint_states', self.joints.append, 10
        )
        self.create_subscription(TFMessage, '/tf', self._on_tf, 10)
        self.publisher = self.create_publisher(Twist, cmd_vel, 10)
        self.reset = self.create_client(Trigger, '/diff_drives/rover/reset')
        self.command = None
        self.create_timer(0.05, self._send)

    def _on_tf(self, msg):
        for transform in msg.transforms:
            self.frames[transform.child_frame_id] = transform

    def _send(self):
        if self.command is not None:
            self.publisher.publish(self.command)

    def drive(self, linear, angular):
        self.command = Twist()
        self.command.linear.x = linear
        self.command.angular.z = angular

    def stop_sending(self):
        self.command = None

    def last(self):
        """Return the newest odometry, or one at rest at the origin before any arrives."""
        return self.odom[-1] if self.odom else Odometry()


def wait_for_subscriber(nodes, probe):
    assert spin_until(nodes, lambda: probe.publisher.get_subscription_count() > 0)


def test_wheel_geometry_and_limits():
    assert (WHEEL_SEPARATION_M, WHEEL_RADIUS_M) == (0.3, 0.05)
    assert (MAX_LINEAR, MAX_ANGULAR, CMD_VEL_TIMEOUT) == (0.5, 2.0, 0.5)


def test_base_starts_at_the_origin_of_its_odometry_frame(ros):
    base = ros.add(VirtualDiffDriveNode('rover'))
    probe = ros.add(Probe())
    assert base.get_fully_qualified_name() == '/diff_drives/rover'

    assert spin_until([base, probe], lambda: probe.odom and probe.truth and probe.joints)
    odom = probe.last()
    assert odom.header.frame_id == 'rover_odom'
    assert odom.child_frame_id == 'rover_base_link'
    assert (odom.pose.pose.position.x, odom.pose.pose.position.y) == (0.0, 0.0)
    assert odom.pose.pose.orientation.w == 1.0
    assert odom.header.stamp.sec > 0 or odom.header.stamp.nanosec > 0
    # Odometry is an estimate: it says how sure it is (x, y and yaw; z and tilt are unused).
    assert odom.pose.covariance[0] > 0.0 and odom.pose.covariance[35] > 0.0
    assert list(probe.joints[-1].name) == ['rover_left_wheel_joint', 'rover_right_wheel_joint']


def test_base_drives_straight_ahead_with_both_wheels_at_the_same_speed(ros):
    base = ros.add(VirtualDiffDriveNode('rover'))
    probe = ros.add(Probe())
    nodes = [base, probe]
    wait_for_subscriber(nodes, probe)

    probe.drive(0.2, 0.0)

    assert spin_until(nodes, lambda: probe.last().pose.pose.position.x > 0.2, timeout=3.0)
    odom = probe.last()
    assert abs(odom.pose.pose.position.y) < 1e-9
    assert abs(yaw(odom.pose.pose)) < 1e-9
    assert math.isclose(odom.twist.twist.linear.x, 0.2, rel_tol=1e-6)
    # v / r = 0.2 / 0.05 = 4 rad/s on each wheel.
    joints = probe.joints[-1]
    assert [round(v, 6) for v in joints.velocity] == [4.0, 4.0]
    assert joints.position[0] > 0.0 and math.isclose(joints.position[0], joints.position[1])


def test_base_turns_in_place_with_its_wheels_going_opposite_ways(ros):
    base = ros.add(VirtualDiffDriveNode('rover'))
    probe = ros.add(Probe())
    nodes = [base, probe]
    wait_for_subscriber(nodes, probe)

    probe.drive(0.0, 1.0)

    assert spin_until(nodes, lambda: yaw(probe.last().pose.pose) > 0.5, timeout=3.0)
    odom = probe.last()
    assert abs(odom.pose.pose.position.x) < 1e-9 and abs(odom.pose.pose.position.y) < 1e-9
    assert math.isclose(odom.twist.twist.angular.z, 1.0, rel_tol=1e-6)
    # ω · L/2 / r = 1.0 · 0.15 / 0.05 = 3 rad/s, the left wheel backwards.
    assert [round(v, 6) for v in probe.joints[-1].velocity] == [-3.0, 3.0]


def test_base_drives_an_arc_to_the_left(ros):
    base = ros.add(VirtualDiffDriveNode('rover'))
    probe = ros.add(Probe())
    nodes = [base, probe]
    wait_for_subscriber(nodes, probe)

    probe.drive(0.3, 1.0)

    assert spin_until(nodes, lambda: yaw(probe.last().pose.pose) > 0.5, timeout=3.0)
    pose = probe.last().pose.pose
    assert pose.position.x > 0.0 and pose.position.y > 0.0
    # On a circle of radius v / ω = 0.3 m about (0, 0.3).
    assert math.isclose(math.hypot(pose.position.x, pose.position.y - 0.3), 0.3, rel_tol=1e-3)


def test_base_stops_when_the_commands_stop_coming(ros):
    base = ros.add(VirtualDiffDriveNode('rover'))
    probe = ros.add(Probe())
    nodes = [base, probe]
    wait_for_subscriber(nodes, probe)

    probe.drive(0.2, 0.0)
    assert spin_until(nodes, lambda: probe.last().twist.twist.linear.x > 0.0)
    probe.stop_sending()

    assert spin_until(nodes, lambda: probe.last().twist.twist.linear.x == 0.0, timeout=2.0)
    stopped = probe.last().pose.pose.position.x
    count = len(probe.odom)
    assert spin_until(nodes, lambda: len(probe.odom) > count + 3)
    assert probe.last().pose.pose.position.x == stopped


def test_base_keeps_commands_within_its_limits_and_ignores_ones_that_are_not_numbers(ros):
    base = ros.add(VirtualDiffDriveNode('rover'))
    probe = ros.add(Probe())
    nodes = [base, probe]
    wait_for_subscriber(nodes, probe)

    probe.drive(3.0, -9.0)
    assert spin_until(nodes, lambda: probe.last().twist.twist.linear.x == MAX_LINEAR)
    assert math.isclose(probe.last().twist.twist.angular.z, -MAX_ANGULAR)

    probe.drive(math.nan, 0.0)
    assert spin_until(nodes, lambda: probe.last().twist.twist.linear.x == 0.0, timeout=2.0)


def test_odometry_drifts_from_where_the_base_really_is_when_a_wheel_slips(ros):
    base = ros.add(VirtualDiffDriveNode('rover', parameter_overrides=[
        Parameter('slip', value=0.2),
    ]))
    probe = ros.add(Probe())
    nodes = [base, probe]
    wait_for_subscriber(nodes, probe)

    probe.drive(0.3, 0.0)

    assert spin_until(nodes, lambda: probe.last().pose.pose.position.x > 0.4, timeout=3.0)
    odom, truth = probe.last().pose.pose, probe.truth[-1].pose.pose
    # The wheels counted a straight line; the slipping right wheel really turned it right.
    assert abs(odom.position.y) < 1e-9 and abs(yaw(odom)) < 1e-9
    assert truth.position.y < -0.01 and yaw(truth) < -0.05
    assert truth.position.x < odom.position.x
    assert probe.truth[-1].header.frame_id == 'rover_odom'


def test_base_sends_its_odometry_as_a_frame_on_tf(ros):
    base = ros.add(VirtualDiffDriveNode('rover'))
    probe = ros.add(Probe())
    nodes = [base, probe]
    wait_for_subscriber(nodes, probe)

    probe.drive(0.2, 0.5)
    assert spin_until(nodes, lambda: yaw(probe.last().pose.pose) > 0.2, timeout=3.0)
    probe.stop_sending()
    assert spin_until(nodes, lambda: probe.last().twist.twist.angular.z == 0.0, timeout=2.0)
    assert spin_until(
        nodes,
        lambda: 'rover_base_link' in probe.frames
        and math.isclose(
            probe.frames['rover_base_link'].transform.translation.x,
            probe.last().pose.pose.position.x,
        ),
    )
    frame = probe.frames['rover_base_link']
    assert frame.header.frame_id == 'rover_odom'
    assert math.isclose(frame.transform.rotation.z, probe.last().pose.pose.orientation.z)


def test_reset_puts_the_base_back_at_the_origin(ros):
    base = ros.add(VirtualDiffDriveNode('rover', parameter_overrides=[
        Parameter('slip', value=0.1),
    ]))
    probe = ros.add(Probe())
    nodes = [base, probe]
    wait_for_subscriber(nodes, probe)
    probe.drive(0.5, 0.0)
    assert spin_until(nodes, lambda: probe.last().pose.pose.position.x > 0.2, timeout=3.0)
    probe.stop_sending()
    assert spin_until(nodes, lambda: probe.last().twist.twist.linear.x == 0.0, timeout=2.0)

    assert probe.reset.wait_for_service(timeout_sec=2.0)
    future = probe.reset.call_async(Trigger.Request())
    assert spin_until(nodes, future.done)
    assert future.result().success

    assert spin_until(
        nodes,
        lambda: probe.last().pose.pose.position.x == 0.0
        and probe.truth[-1].pose.pose.position.x == 0.0
        and probe.joints[-1].position[0] == 0.0,
    )


@pytest.mark.parametrize('name, value', [('slip', -0.01), ('slip', 0.31), ('topic', 'bad name')])
def test_base_rejects_slip_out_of_range_and_bad_topics(ros, name, value):
    base = ros.add(VirtualDiffDriveNode('rover'))

    assert not base.set_parameters([Parameter(name, value=value)])[0].successful


def test_base_listens_to_another_topic_when_rewired(ros):
    base = ros.add(VirtualDiffDriveNode('rover'))
    probe = ros.add(Probe(cmd_vel='/my_cmd_vel'))
    nodes = [base, probe]

    assert base.set_parameters([Parameter('topic', value='/my_cmd_vel')])[0].successful
    wait_for_subscriber(nodes, probe)
    probe.drive(0.2, 0.0)

    assert spin_until(nodes, lambda: probe.last().pose.pose.position.x > 0.05, timeout=3.0)


def test_base_is_held_by_a_pillar_while_its_wheels_go_on_turning(ros):
    world = World()
    world.build([Pillar(0.5, 0.0, 0.2)])
    base = ros.add(VirtualDiffDriveNode('rover', world=world))
    probe = ros.add(Probe())
    nodes = [base, probe]
    wait_for_subscriber(nodes, probe)
    touches = 0.5 - 0.2 - BODY_RADIUS

    probe.drive(0.5, 0.0)
    assert spin_until(nodes, lambda: probe.last().pose.pose.position.x > 0.4, timeout=3.0)

    truth = probe.truth[-1]
    assert math.isclose(truth.pose.pose.position.x, touches, abs_tol=1e-3)
    # The odometry only counts the wheels, so it has the base going on at full speed.
    assert probe.last().twist.twist.linear.x == 0.5
    assert math.isclose(truth.twist.twist.linear.x, 0.0, abs_tol=1e-3)

    probe.drive(-0.5, 0.0)
    assert spin_until(
        nodes, lambda: probe.truth[-1].pose.pose.position.x < touches - 0.05, timeout=3.0
    )
    assert math.isclose(probe.truth[-1].twist.twist.linear.x, -0.5, rel_tol=1e-3)


def test_base_is_in_the_world_from_its_start_to_its_end(ros):
    world = World()
    base = ros.add(VirtualDiffDriveNode('rover', world=world))
    probe = ros.add(Probe())
    nodes = [base, probe]
    wait_for_subscriber(nodes, probe)
    assert world.body('rover').x == 0.0

    probe.drive(0.5, 0.0)
    assert spin_until(nodes, lambda: world.body('rover').x > 0.1, timeout=3.0)
    probe.stop_sending()
    assert spin_until(nodes, lambda: probe.last().twist.twist.linear.x == 0.0, timeout=2.0)
    assert probe.reset.wait_for_service(timeout_sec=2.0)
    future = probe.reset.call_async(Trigger.Request())
    assert spin_until(nodes, future.done)
    # After a reset the world has the base at the start too, not at where it was left.
    assert world.body('rover').x == 0.0

    ros.destroy(base)
    assert world.body('rover') is None


def test_the_true_speed_is_that_of_the_base_and_not_of_its_slipping_wheels(ros):
    base = ros.add(VirtualDiffDriveNode('rover', parameter_overrides=[
        Parameter('slip', value=0.2),
    ]))
    probe = ros.add(Probe())
    nodes = [base, probe]
    wait_for_subscriber(nodes, probe)

    probe.drive(0.5, 0.0)

    assert spin_until(nodes, lambda: probe.last().pose.pose.position.x > 0.2, timeout=3.0)
    assert probe.last().twist.twist.linear.x == 0.5
    # Left 0.5 m/s and right 0.4 m/s: 0.45 m/s ahead, turning right at 0.1 / 0.3 rad/s.
    assert math.isclose(probe.truth[-1].twist.twist.linear.x, 0.45, rel_tol=1e-3)
    assert math.isclose(probe.truth[-1].twist.twist.angular.z, -1.0 / 3.0, rel_tol=1e-3)


def test_base_gathers_and_loses_speed_no_faster_than_its_limit(ros):
    base = ros.add(VirtualDiffDriveNode('rover', parameter_overrides=[
        Parameter('max_acceleration', value=0.5),
    ]))
    probe = ros.add(Probe())
    nodes = [base, probe]
    wait_for_subscriber(nodes, probe)

    probe.drive(0.5, 0.0)
    assert spin_until(nodes, lambda: probe.last().twist.twist.linear.x == 0.5, timeout=3.0)
    speeds = [odom.twist.twist.linear.x for odom in probe.odom]
    assert all(b - a <= 0.5 * 0.2 for a, b in zip(speeds, speeds[1:])), speeds
    assert len([s for s in speeds if 0.0 < s < 0.5]) >= 6, speeds

    # A stop is a command too: it rolls v² / 2a = 0.25 m further.
    started = probe.last().pose.pose.position.x
    probe.drive(0.0, 0.0)
    assert spin_until(nodes, lambda: probe.last().twist.twist.linear.x == 0.0, timeout=3.0)
    rolled = probe.last().pose.pose.position.x - started
    # It went on at full speed until the command came, for up to 0.15 s.
    assert 0.25 - 1e-6 <= rolled <= 0.25 + 0.5 * 0.2, rolled
    assert spin_until(nodes, lambda: math.isclose(
        probe.truth[-1].pose.pose.position.x, probe.last().pose.pose.position.x, rel_tol=1e-6
    ))


def test_base_also_slows_down_gently_when_the_commands_stop_coming(ros):
    base = ros.add(VirtualDiffDriveNode('rover', parameter_overrides=[
        Parameter('max_acceleration', value=1.0),
    ]))
    probe = ros.add(Probe())
    nodes = [base, probe]
    wait_for_subscriber(nodes, probe)
    probe.drive(0.5, 0.0)
    assert spin_until(nodes, lambda: probe.last().twist.twist.linear.x == 0.5, timeout=3.0)

    probe.stop_sending()

    assert spin_until(nodes, lambda: 0.0 < probe.last().twist.twist.linear.x < 0.5, timeout=2.0)
    assert spin_until(nodes, lambda: probe.last().twist.twist.linear.x == 0.0, timeout=2.0)


def test_reset_stops_a_base_that_was_still_rolling(ros):
    base = ros.add(VirtualDiffDriveNode('rover', parameter_overrides=[
        Parameter('max_acceleration', value=0.1),
    ]))
    probe = ros.add(Probe())
    nodes = [base, probe]
    wait_for_subscriber(nodes, probe)
    probe.drive(0.5, 0.0)
    assert spin_until(nodes, lambda: probe.last().twist.twist.linear.x > 0.1, timeout=3.0)
    probe.drive(0.0, 0.0)
    spin_until(nodes, lambda: False, timeout=0.2)

    assert probe.reset.wait_for_service(timeout_sec=2.0)
    future = probe.reset.call_async(Trigger.Request())
    assert spin_until(nodes, future.done)
    sent = len(probe.odom)

    assert spin_until(nodes, lambda: len(probe.odom) > sent + 2)
    assert probe.last().twist.twist.linear.x == 0.0
    assert probe.last().pose.pose.position.x == 0.0


@pytest.mark.parametrize('value', [-0.1, 5.1])
def test_base_rejects_an_acceleration_limit_out_of_range(ros, value):
    base = ros.add(VirtualDiffDriveNode('rover'))
    assert base.get_parameter('max_acceleration').value == 0.0

    assert not base.set_parameters([Parameter('max_acceleration', value=value)])[0].successful


def test_reset_forgets_the_command_that_was_still_in_force(ros):
    base = ros.add(VirtualDiffDriveNode('rover'))
    probe = ros.add(Probe())
    nodes = [base, probe]
    wait_for_subscriber(nodes, probe)
    assert probe.reset.wait_for_service(timeout_sec=2.0)
    probe.drive(0.5, 0.0)
    assert spin_until(nodes, lambda: probe.last().twist.twist.linear.x > 0.0, timeout=3.0)
    # The last command is younger than the 0.5 s after which the base stops by itself.
    probe.stop_sending()
    spin_until(nodes, lambda: False, timeout=0.1)

    future = probe.reset.call_async(Trigger.Request())
    assert spin_until(nodes, future.done)
    sent = len(probe.odom)

    assert spin_until(nodes, lambda: len(probe.odom) > sent + 1)
    assert all(msg.pose.pose.position.x == 0.0 for msg in probe.odom[sent + 1:])
    assert all(msg.twist.twist.linear.x == 0.0 for msg in probe.odom[sent + 1:])
