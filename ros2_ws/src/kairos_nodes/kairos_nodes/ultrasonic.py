"""Virtual ultrasonic range finder: publishes sensor_msgs/Range, the standard message for it."""
import math

from rcl_interfaces.msg import FloatingPointRange, ParameterDescriptor
import rclpy
from rclpy.node import Node
from sensor_msgs.msg import Range

from kairos_nodes.beat import Beat
from kairos_nodes.mount import Mount
from kairos_nodes.sensor_output import SensorOutput
from kairos_nodes.topics import (
    on_topic_changed,
    reject_invalid_topic,
    TOPIC_PARAMETER,
)
from kairos_nodes.world import BODY_RADIUS, RunStart, World

ULTRASONIC_NAMESPACE = '/ultrasonics'
DEFAULT_ULTRASONIC_NAME = 'front'
# What a common hobby ultrasonic sensor (an HC-SR04, say) can measure.
MIN_RANGE_M = 0.02
MAX_RANGE_M = 4.0
FIELD_OF_VIEW_RAD = math.radians(15)
# The simulated distance may go past what the sensor measures, to show what it sends then.
MAX_DISTANCE_M = 5.0
DEFAULT_DISTANCE_M = 1.0
PUBLISH_RATE_HZ = 10.0
DEFAULT_TOPIC = '~/range'
# On a base it looks this way and that in its cone: every degree, and along both edges.
CONE_RAD = [math.radians(degrees) for degrees in (-7.5, *range(-7, 8), 7.5)]


def measured_range(distance: float) -> float:
    """Return what the sensor reports for an obstacle `distance` metres away (REP 117).

    Nearer than it can measure is -inf, and nothing within reach (no echo) is +inf.
    """
    if distance < MIN_RANGE_M:
        return -math.inf
    if distance > MAX_RANGE_M:
        return math.inf
    return distance


def see_nothing(message: Range):
    """Make it what comes when no echo does, although something is there."""
    message.range = math.inf


class VirtualUltrasonicNode(Node):
    """Node /ultrasonics/<name>: publishes /ultrasonics/<name>/range (sensor_msgs/Range).

    The `distance` parameter (0 to 5 m) is how far the obstacle is. Besides the range, each
    message says how it was measured: ultrasound, a 15° cone, from 0.02 to 4 m, in the frame
    <name>_ultrasonic. Setting `topic` moves the output.

    With `mount` set to the name of a diff drive, it is on the edge of that base, looking
    `mount_angle` degrees to the left of its front, and measures the room from there: `distance`
    does not count. It tells on /tf where it is, and sends nothing while there is no such base.

    On a base or not, `noise` (m) is the standard deviation of what it reads, and `delay` (s) how
    long after measuring it sends; the time in the header is when it measured. `dropout` is the
    share of the readings that get lost, see SensorOutput.
    """

    def __init__(self, name: str = DEFAULT_ULTRASONIC_NAME, world: World = None, **kwargs):
        super().__init__(name, namespace=ULTRASONIC_NAMESPACE, **kwargs)
        self._frame_id = f'{name}_ultrasonic'
        self.declare_parameter(
            'distance',
            DEFAULT_DISTANCE_M,
            ParameterDescriptor(
                description='Simulated distance to the obstacle in m',
                floating_point_range=[
                    FloatingPointRange(from_value=0.0, to_value=MAX_DISTANCE_M, step=0.0)
                ],
            ),
        )
        self._mount = Mount(self, world, self._frame_id)
        self._output = SensorOutput(self, Range, PUBLISH_RATE_HZ, see_nothing)
        self.declare_parameter(
            'mount_angle',
            0.0,
            ParameterDescriptor(
                description='Which way it looks on a base: degrees to the left of the front',
                floating_point_range=[
                    FloatingPointRange(from_value=-180.0, to_value=180.0, step=0.0)
                ],
            ),
        )
        self.declare_parameter(
            TOPIC_PARAMETER, DEFAULT_TOPIC, ParameterDescriptor(description='Output topic')
        )
        self.add_on_set_parameters_callback(lambda params: reject_invalid_topic(self, params))
        self.add_post_set_parameters_callback(
            lambda params: on_topic_changed(params, self._output.rewire)
        )
        self._output.rewire(self.get_parameter(TOPIC_PARAMETER).value)
        self._beat = Beat(self, 1.0 / PUBLISH_RATE_HZ, self._publish)
        self._mount.world.join_runs(self.get_fully_qualified_name(), self._begin_run)

    def _begin_run(self, start: RunStart):
        if self._mount.base:
            self._output.drop_waiting()
            self._beat.shift(start.beat / PUBLISH_RATE_HZ)

    def _distance_on_base(self, stamp):
        """Return how far the nearest thing in its cone is, or None while there is no base."""
        pose = self._mount.pose()
        if pose is None:
            return None
        angle = math.radians(float(self.get_parameter('mount_angle').value))
        self._mount.send_frame(
            stamp, BODY_RADIUS * math.cos(angle), BODY_RADIUS * math.sin(angle), angle
        )
        ahead = pose.yaw + angle
        x = pose.x + BODY_RADIUS * math.cos(ahead)
        y = pose.y + BODY_RADIUS * math.sin(ahead)
        return min(self._mount.world.ray(x, y, ahead + beam) for beam in CONE_RAD)

    def _publish(self):
        stamp = self.get_clock().now().to_msg()
        if self._mount.base:
            distance = self._distance_on_base(stamp)
            if distance is None:
                return
        else:
            distance = float(self.get_parameter('distance').value)
        message = Range()
        message.header.stamp = stamp
        message.header.frame_id = self._frame_id
        message.radiation_type = Range.ULTRASOUND
        message.field_of_view = FIELD_OF_VIEW_RAD
        message.min_range = MIN_RANGE_M
        message.max_range = MAX_RANGE_M
        message.range = measured_range(self._output.with_noise([distance])[0])
        self._output.send(message)

    def destroy_node(self):
        self._mount.world.leave_runs(self.get_fully_qualified_name())
        return super().destroy_node()


def main(args=None):
    rclpy.init(args=args)
    node = VirtualUltrasonicNode()
    try:
        rclpy.spin(node)
    except KeyboardInterrupt:
        pass
    finally:
        node.destroy_node()
        rclpy.try_shutdown()
