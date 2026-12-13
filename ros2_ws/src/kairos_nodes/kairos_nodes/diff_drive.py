"""Virtual differential drive base: two wheels, a Twist to drive it, and odometry that drifts."""
import copy
import math

from geometry_msgs.msg import TransformStamped, Twist
from nav_msgs.msg import Odometry
from rcl_interfaces.msg import FloatingPointRange, ParameterDescriptor
import rclpy
from rclpy.node import Node
from sensor_msgs.msg import JointState
from std_srvs.srv import Trigger
from tf2_ros import TransformBroadcaster

from kairos_nodes.beat import Beat
from kairos_nodes.imperfections import change_speed, MAX_ACCELERATION_LIMIT
from kairos_nodes.topics import (
    full_topic_name,
    on_topic_changed,
    reject_invalid_topic,
    TOPIC_PARAMETER,
)
from kairos_nodes.world import RunStart, World

DIFF_DRIVE_NAMESPACE = '/diff_drives'
DEFAULT_DIFF_DRIVE_NAME = 'rover'
DEFAULT_TOPIC = '~/cmd_vel'
# These do not move on a remap.
ODOM_TOPIC = '~/odom'
GROUND_TRUTH_TOPIC = '~/ground_truth'
JOINT_STATES_TOPIC = '~/joint_states'
PUBLISH_RATE_HZ = 10.0
WHEEL_SEPARATION_M = 0.3
WHEEL_RADIUS_M = 0.05
MAX_LINEAR = 0.5
MAX_ANGULAR = 2.0
# Like diff_drive_controller's cmd_vel_timeout: with no command for this long, it stops.
CMD_VEL_TIMEOUT = 0.5
MAX_SLIP = 0.3
# How sure the odometry is: x, y and yaw. z, roll and pitch are unused, so huge.
POSE_COVARIANCE_DIAGONAL = (0.001, 0.001, 1e6, 1e6, 1e6, 0.03)
TWIST_COVARIANCE_DIAGONAL = (0.001, 0.001, 1e6, 1e6, 1e6, 0.03)


def _diagonal(values):
    covariance = [0.0] * 36
    for i, value in enumerate(values):
        covariance[i * 6 + i] = value
    return covariance


class Pose:
    """A pose on the floor, moved along by how far each wheel's contact with it went."""

    def __init__(self):
        self.x = 0.0
        self.y = 0.0
        self.yaw = 0.0

    def advance(self, left: float, right: float):
        distance = (left + right) / 2.0
        turn = (right - left) / WHEEL_SEPARATION_M
        if abs(turn) < 1e-12:
            self.x += distance * math.cos(self.yaw)
            self.y += distance * math.sin(self.yaw)
        else:
            # Along an arc: exact while the wheel speeds stay the same.
            radius = distance / turn
            self.x += radius * (math.sin(self.yaw + turn) - math.sin(self.yaw))
            self.y -= radius * (math.cos(self.yaw + turn) - math.cos(self.yaw))
        self.yaw = math.atan2(math.sin(self.yaw + turn), math.cos(self.yaw + turn))


def travelled(before: Pose, after: Pose):
    """Return how far ahead (m) and how much to the left (rad) a short move took a base."""
    turn = math.atan2(math.sin(after.yaw - before.yaw), math.cos(after.yaw - before.yaw))
    heading = before.yaw + turn / 2.0
    chord = (after.x - before.x) * math.cos(heading) + (after.y - before.y) * math.sin(heading)
    # The arc is a little longer than the straight line between its ends.
    return (chord if abs(turn) < 1e-9 else chord * (turn / 2.0) / math.sin(turn / 2.0)), turn


class VirtualDiffDriveNode(Node):
    """Node /diff_drives/<name>: a two-wheeled base driven by /diff_drives/<name>/cmd_vel.

    The command (geometry_msgs/Twist: linear.x in m/s, angular.z in rad/s, held to ±0.5 and ±2;
    one with a value that is not a number is ignored) sets the speeds of the wheels, 0.3 m
    apart and 0.05 m in radius. With no command for 0.5 s it stops. Where a wheel meets the floor
    its speed changes by no more than `max_acceleration` m/s², speeding up or slowing down; 0, the
    default, is no limit. At 10 Hz it sends:

    - ~/odom (nav_msgs/Odometry): where it thinks it is, from how far the wheels turned, in the
      frame <name>_odom, for <name>_base_link; and the same as a frame on /tf.
    - ~/ground_truth (nav_msgs/Odometry): where it really is and how fast it really goes. With
      `slip` above 0 the right wheel slips by that fraction, so the odometry drifts away from it.
    - ~/joint_states (sensor_msgs/JointState): the wheels' angles and speeds.

    While there is a room (see world_node.py), its walls and pillars hold the base where it
    touches them. Its wheels go on turning, so the odometry goes on too.

    The service ~/reset (std_srvs/Trigger) puts it back at the origin, at rest. A run that /world
    starts does so too, but a little off the origin and with its timer moved.
    Setting `topic` moves the input.
    """

    def __init__(self, name: str = DEFAULT_DIFF_DRIVE_NAME, world: World = None, **kwargs):
        super().__init__(name, namespace=DIFF_DRIVE_NAMESPACE, **kwargs)
        self._world = world if world is not None else World()
        self._odom_frame = f'{name}_odom'
        self._base_frame = f'{name}_base_link'
        self._joints = [f'{name}_left_wheel_joint', f'{name}_right_wheel_joint']
        self.declare_parameter(
            'slip',
            0.0,
            ParameterDescriptor(
                description='How much of its turning the right wheel loses to slipping (0 to 0.3)',
                floating_point_range=[
                    FloatingPointRange(from_value=0.0, to_value=MAX_SLIP, step=0.0)
                ],
            ),
        )
        self.declare_parameter(
            'max_acceleration',
            0.0,
            ParameterDescriptor(
                description='How fast a wheel may change its speed, in m/s² (0 = no limit)',
                floating_point_range=[
                    FloatingPointRange(from_value=0.0, to_value=MAX_ACCELERATION_LIMIT, step=0.0)
                ],
            ),
        )
        self.declare_parameter(
            TOPIC_PARAMETER, DEFAULT_TOPIC, ParameterDescriptor(description='Input topic')
        )
        self.add_on_set_parameters_callback(lambda params: reject_invalid_topic(self, params))
        self.add_post_set_parameters_callback(
            lambda params: on_topic_changed(params, self._rewire)
        )
        self._linear = 0.0
        self._angular = 0.0
        self._last_command = None
        self._last_tick = None
        self._reset()
        self._subscription = None
        self._rewire(self.get_parameter(TOPIC_PARAMETER).value)
        self._odom = self.create_publisher(Odometry, ODOM_TOPIC, 10)
        self._truth = self.create_publisher(Odometry, GROUND_TRUTH_TOPIC, 10)
        self._joint_states = self.create_publisher(JointState, JOINT_STATES_TOPIC, 10)
        self._tf_broadcaster = TransformBroadcaster(self)
        self.create_service(Trigger, '~/reset', self._on_reset)
        self._beat = Beat(self, 1.0 / PUBLISH_RATE_HZ, self._step)
        self._world.join_runs(self.get_fully_qualified_name(), self._begin_run)

    def _begin_run(self, start: RunStart):
        """Stand near the origin as if just switched on: no command yet, and the odometry at 0."""
        self._reset()
        self._real.x, self._real.y = start.x, start.y
        self._last_command = None
        self._last_tick = None
        self._beat.shift(start.beat / PUBLISH_RATE_HZ)

    def _reset(self):
        self._estimate = Pose()
        self._real = Pose()
        self._world.add_body(self.get_name(), self._real)
        self._wheel_angles = [0.0, 0.0]
        self._wheel_speeds = [0.0, 0.0]  # left and right, over the floor, in m/s

    def _rewire(self, topic: str):
        if self._subscription is not None:
            self.destroy_subscription(self._subscription)
        self._subscription = self.create_subscription(
            Twist, full_topic_name(self, topic), self._on_cmd_vel, 10
        )

    def _on_cmd_vel(self, msg: Twist):
        if not (math.isfinite(msg.linear.x) and math.isfinite(msg.angular.z)):
            return
        self._linear = max(-MAX_LINEAR, min(MAX_LINEAR, msg.linear.x))
        self._angular = max(-MAX_ANGULAR, min(MAX_ANGULAR, msg.angular.z))
        self._last_command = self.get_clock().now()

    def _on_reset(self, request, response):
        self._reset()
        # At rest: the command that was in force would drive it off again until it timed out.
        self._linear = 0.0
        self._angular = 0.0
        self._last_command = None
        response.success = True
        response.message = 'back at the origin'
        return response

    def _step(self):
        now = self.get_clock().now()
        dt = 1.0 / PUBLISH_RATE_HZ
        if self._last_tick is not None:
            # Never 0 or less, even if the system clock is set back in between.
            dt = max(1e-6, (now - self._last_tick).nanoseconds / 1e9)
        self._last_tick = now
        if self._last_command is None or (
            (now - self._last_command).nanoseconds / 1e9 > CMD_VEL_TIMEOUT
        ):
            self._linear = 0.0
            self._angular = 0.0

        half_track = self._angular * WHEEL_SEPARATION_M / 2.0
        limit = float(self.get_parameter('max_acceleration').value)
        rolled = [0.0, 0.0]
        for i, wanted in enumerate((self._linear - half_track, self._linear + half_track)):
            self._wheel_speeds[i], rolled[i] = change_speed(
                self._wheel_speeds[i], wanted, limit, dt
            )
            self._wheel_angles[i] += rolled[i] / WHEEL_RADIUS_M
        left, right = rolled
        # The wheels count every turn; on the floor the right one loses some to slipping.
        self._estimate.advance(left, right)
        slip = float(self.get_parameter('slip').value)
        before = copy.copy(self._real)
        self._world.drive(self._real, left, right * (1.0 - slip))
        distance, turn = travelled(before, self._real)

        stamp = now.to_msg()
        left_speed, right_speed = self._wheel_speeds
        odom = self._odometry(
            self._estimate,
            (left_speed + right_speed) / 2.0,
            (right_speed - left_speed) / WHEEL_SEPARATION_M,
            stamp,
        )
        self._odom.publish(odom)
        self._truth.publish(self._odometry(self._real, distance / dt, turn / dt, stamp))
        joints = JointState()
        joints.header.stamp = stamp
        joints.name = list(self._joints)
        joints.position = list(self._wheel_angles)
        joints.velocity = [speed / WHEEL_RADIUS_M for speed in self._wheel_speeds]
        self._joint_states.publish(joints)
        frame = TransformStamped()
        frame.header = odom.header
        frame.child_frame_id = self._base_frame
        frame.transform.translation.x = odom.pose.pose.position.x
        frame.transform.translation.y = odom.pose.pose.position.y
        frame.transform.rotation = odom.pose.pose.orientation
        self._tf_broadcaster.sendTransform(frame)

    def _odometry(self, pose: Pose, linear: float, angular: float, stamp) -> Odometry:
        msg = Odometry()
        msg.header.stamp = stamp
        msg.header.frame_id = self._odom_frame
        msg.child_frame_id = self._base_frame
        msg.pose.pose.position.x = pose.x
        msg.pose.pose.position.y = pose.y
        msg.pose.pose.orientation.z = math.sin(pose.yaw / 2.0)
        msg.pose.pose.orientation.w = math.cos(pose.yaw / 2.0)
        msg.pose.covariance = _diagonal(POSE_COVARIANCE_DIAGONAL)
        msg.twist.twist.linear.x = linear
        msg.twist.twist.angular.z = angular
        msg.twist.covariance = _diagonal(TWIST_COVARIANCE_DIAGONAL)
        return msg

    def destroy_node(self):
        self._world.leave_runs(self.get_fully_qualified_name())
        self._world.remove_body(self.get_name())
        return super().destroy_node()


def main(args=None):
    rclpy.init(args=args)
    node = VirtualDiffDriveNode()
    try:
        rclpy.spin(node)
    except KeyboardInterrupt:
        pass
    finally:
        node.destroy_node()
        rclpy.try_shutdown()
