"""Virtual 2D LiDAR: scans a virtual room with one pillar and publishes sensor_msgs/LaserScan."""
import math

from rcl_interfaces.msg import FloatingPointRange, ParameterDescriptor
import rclpy
from rclpy.node import Node
from sensor_msgs.msg import LaserScan

from kairos_nodes.topics import (
    full_topic_name,
    on_topic_changed,
    reject_invalid_topic,
    TOPIC_PARAMETER,
)

LIDAR_NAMESPACE = '/lidars'
DEFAULT_LIDAR_NAME = 'top'
DEFAULT_TOPIC = '~/scan'
PUBLISH_RATE_HZ = 10.0
# The room: 6 m along x by 4 m along y, with the LiDAR in the middle, facing +x.
ROOM_HALF_X = 3.0
ROOM_HALF_Y = 2.0
# One round pillar, placed by where the LiDAR sees it: an angle and a distance.
OBSTACLE_RADIUS = 0.25
DISTANCE_RANGE = (0.5, 1.5)  # keeps the pillar off the LiDAR and inside the room
# One beam per degree, all the way round.
BEAMS = 360
ANGLE_MIN = -math.pi
ANGLE_INCREMENT = 2 * math.pi / BEAMS
RANGE_MIN = 0.12
RANGE_MAX = 3.5


def _hit_pillar(dx: float, dy: float, obstacle):
    """Return how far along (dx, dy) the beam meets the pillar, or None."""
    angle, distance = obstacle
    cx, cy = distance * math.cos(angle), distance * math.sin(angle)
    along = dx * cx + dy * cy
    gap = along * along - (cx * cx + cy * cy - OBSTACLE_RADIUS ** 2)
    if gap < 0:
        return None
    t = along - math.sqrt(gap)
    return t if t > 0 else None


def scan_ranges(obstacle):
    """Return the 360 ranges from angle_min, one per degree; +inf past range_max.

    `obstacle` is (angle in rad, distance in m) of the pillar, or None for an empty room.
    """
    ranges = []
    for i in range(BEAMS):
        angle = ANGLE_MIN + i * ANGLE_INCREMENT
        dx, dy = math.cos(angle), math.sin(angle)
        walls = [
            half / abs(d) for half, d in ((ROOM_HALF_X, dx), (ROOM_HALF_Y, dy)) if abs(d) > 1e-12
        ]
        distance = min(walls)
        if obstacle is not None:
            pillar = _hit_pillar(dx, dy, obstacle)
            if pillar is not None:
                distance = min(distance, pillar)
        ranges.append(distance if distance <= RANGE_MAX else math.inf)
    return ranges


class VirtualLidarNode(Node):
    """Node /lidars/<name>: publishes /lidars/<name>/scan (sensor_msgs/LaserScan) at 10 Hz.

    It stands in the middle of a 6 m x 4 m room, facing +x, and measures one beam per degree
    from -180°: 360 ranges per message. A pillar 0.25 m in radius stands where the
    `obstacle_angle` (degrees) and `obstacle_distance` (m) parameters say. Beams past 3.5 m (the
    room's corners) read +inf. The frame is <name>_laser. Setting `topic` moves the output.
    """

    def __init__(self, name: str = DEFAULT_LIDAR_NAME, **kwargs):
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
        self.declare_parameter(
            TOPIC_PARAMETER, DEFAULT_TOPIC, ParameterDescriptor(description='Output topic')
        )
        self.add_on_set_parameters_callback(lambda params: reject_invalid_topic(self, params))
        self.add_post_set_parameters_callback(
            lambda params: on_topic_changed(params, self._rewire)
        )
        self._publisher = None
        self._rewire(self.get_parameter(TOPIC_PARAMETER).value)
        self.create_timer(1.0 / PUBLISH_RATE_HZ, self._publish)

    def _rewire(self, topic: str):
        if self._publisher is not None:
            self.destroy_publisher(self._publisher)
        self._publisher = self.create_publisher(LaserScan, full_topic_name(self, topic), 10)

    def _publish(self):
        obstacle = (
            math.radians(float(self.get_parameter('obstacle_angle').value)),
            float(self.get_parameter('obstacle_distance').value),
        )
        scan = LaserScan()
        scan.header.stamp = self.get_clock().now().to_msg()
        scan.header.frame_id = self._frame_id
        scan.angle_min = ANGLE_MIN
        scan.angle_max = ANGLE_MIN + (BEAMS - 1) * ANGLE_INCREMENT
        scan.angle_increment = ANGLE_INCREMENT
        scan.scan_time = 1.0 / PUBLISH_RATE_HZ
        scan.time_increment = scan.scan_time / BEAMS
        scan.range_min = RANGE_MIN
        scan.range_max = RANGE_MAX
        scan.ranges = scan_ranges(obstacle)
        self._publisher.publish(scan)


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
