"""Virtual 2D LiDAR: scans a virtual room with one pillar and publishes sensor_msgs/LaserScan."""
import math

from rcl_interfaces.msg import FloatingPointRange, ParameterDescriptor
import rclpy
from rclpy.node import Node
from sensor_msgs.msg import LaserScan

from kairos_nodes.beat import Beat
from kairos_nodes.mount import Mount
from kairos_nodes.sensor_output import SensorOutput
from kairos_nodes.topics import (
    on_topic_changed,
    reject_invalid_topic,
    TOPIC_PARAMETER,
)
from kairos_nodes.world import cast_ray, Pillar, RunStart, World

LIDAR_NAMESPACE = '/lidars'
DEFAULT_LIDAR_NAME = 'top'
DEFAULT_TOPIC = '~/scan'
PUBLISH_RATE_HZ = 10.0
# One round pillar, placed by where the LiDAR sees it: an angle and a distance.
OBSTACLE_RADIUS = 0.25
DISTANCE_RANGE = (0.5, 1.5)  # keeps the pillar off the LiDAR and inside the room
# One beam per degree, all the way round.
BEAMS = 360
ANGLE_MIN = -math.pi
ANGLE_INCREMENT = 2 * math.pi / BEAMS
RANGE_MIN = 0.12
RANGE_MAX = 3.5


def _scan(distance_along):
    """Return the 360 distances from angle_min, one per degree."""
    return [distance_along(ANGLE_MIN + i * ANGLE_INCREMENT) for i in range(BEAMS)]


def scan_distances(obstacle):
    """Scan from the middle of the room, facing +x.

    `obstacle` is (angle in rad, distance in m) of the pillar, or None for an empty room.
    """
    pillars = []
    if obstacle is not None:
        angle, distance = obstacle
        pillars = [
            Pillar(distance * math.cos(angle), distance * math.sin(angle), OBSTACLE_RADIUS)
        ]
    return _scan(lambda angle: cast_ray(0.0, 0.0, angle, pillars))


def see_nothing(scan: LaserScan):
    """Make it a round in which no beam came back, although something is there."""
    scan.ranges = [math.inf] * BEAMS


class VirtualLidarNode(Node):
    """Node /lidars/<name>: publishes /lidars/<name>/scan (sensor_msgs/LaserScan) at 10 Hz.

    It stands in the middle of a 6 m x 4 m room, facing +x, and measures one beam per degree
    from -180°: 360 ranges per message. A pillar 0.25 m in radius stands where the
    `obstacle_angle` (degrees) and `obstacle_distance` (m) parameters say. Beams past 3.5 m (the
    room's corners) read +inf. The frame is <name>_laser. Setting `topic` moves the output.

    With `mount` set to the name of a diff drive, it is on the middle of that base, facing its
    front, and scans the room of /world from there: the two obstacle parameters do not count. It
    tells on /tf where it is, and sends nothing while there is no such base.

    On a base or not, `noise` (m) is the standard deviation of what it reads, and `delay` (s) how
    long after measuring it sends; the time in the header is when it measured. `dropout` is the
    share of the rounds that get lost, see SensorOutput.
    """

    def __init__(self, name: str = DEFAULT_LIDAR_NAME, world: World = None, **kwargs):
        super().__init__(name, namespace=LIDAR_NAMESPACE, **kwargs)
        self._frame_id = f'{name}_laser'
        self.declare_parameter(
            'obstacle_angle',
            0.0,
            ParameterDescriptor(
                description='Where the pillar is, seen from the LiDAR: degrees from the front',
                floating_point_range=[
                    FloatingPointRange(from_value=-180.0, to_value=180.0, step=0.0)
                ],
            ),
        )
        self.declare_parameter(
            'obstacle_distance',
            1.0,
            ParameterDescriptor(
                description='How far the pillar centre is from the LiDAR, in m',
                floating_point_range=[
                    FloatingPointRange(
                        from_value=DISTANCE_RANGE[0], to_value=DISTANCE_RANGE[1], step=0.0
                    )
                ],
            ),
        )
        self._mount = Mount(self, world, self._frame_id)
        self._output = SensorOutput(self, LaserScan, PUBLISH_RATE_HZ, see_nothing)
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

    def _publish(self):
        stamp = self.get_clock().now().to_msg()
        if self._mount.base:
            pose = self._mount.pose()
            if pose is None:
                return
            self._mount.send_frame(stamp)
            world = self._mount.world
            distances = _scan(lambda angle: world.ray(pose.x, pose.y, pose.yaw + angle))
        else:
            distances = scan_distances((
                math.radians(float(self.get_parameter('obstacle_angle').value)),
                float(self.get_parameter('obstacle_distance').value),
            ))
        scan = LaserScan()
        scan.header.stamp = stamp
        scan.header.frame_id = self._frame_id
        scan.angle_min = ANGLE_MIN
        scan.angle_max = ANGLE_MIN + (BEAMS - 1) * ANGLE_INCREMENT
        scan.angle_increment = ANGLE_INCREMENT
        scan.scan_time = 1.0 / PUBLISH_RATE_HZ
        scan.time_increment = scan.scan_time / BEAMS
        scan.range_min = RANGE_MIN
        scan.range_max = RANGE_MAX
        scan.ranges = [
            distance if distance <= RANGE_MAX else math.inf
            for distance in self._output.with_noise(distances)
        ]
        self._output.send(scan)

    def destroy_node(self):
        self._mount.world.leave_runs(self.get_fully_qualified_name())
        return super().destroy_node()


def main(args=None):
    rclpy.init(args=args)
    node = VirtualLidarNode()
    try:
        rclpy.spin(node)
    except KeyboardInterrupt:
        pass
    finally:
        node.destroy_node()
        rclpy.try_shutdown()
