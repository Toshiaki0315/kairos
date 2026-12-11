"""Virtual GPS receiver: publishes sensor_msgs/NavSatFix, a position and how sure it is of it."""
import math

from rcl_interfaces.msg import FloatingPointRange, ParameterDescriptor, SetParametersResult
import rclpy
from rclpy.node import Node
from sensor_msgs.msg import NavSatFix, NavSatStatus

from kairos_nodes.topics import (
    full_topic_name,
    on_topic_changed,
    reject_invalid_topic,
    TOPIC_PARAMETER,
)

GPS_NAMESPACE = '/gps'
DEFAULT_GPS_NAME = 'roof'
DEFAULT_TOPIC = '~/fix'
# A GPS receiver usually reports once a second.
PUBLISH_RATE_HZ = 1.0
# Near Tokyo Station.
DEFAULT_POSITION = {'latitude': 35.681236, 'longitude': 139.767125, 'altitude': 40.0}
POSITION_RANGES = {
    'latitude': (-90.0, 90.0, 'degrees north'),
    'longitude': (-180.0, 180.0, 'degrees east'),
    'altitude': (-500.0, 9000.0, 'm above the WGS 84 ellipsoid'),
}
FIX_PARAMETER = 'fix'
# What kind of fix it has: the status it reports and how far off it may be (standard
# deviation across and up/down, in m). Without a fix nothing is known of the position.
FIXES = {
    'no_fix': (NavSatStatus.STATUS_NO_FIX, None),
    'fix': (NavSatStatus.STATUS_FIX, (3.0, 5.0)),
    'sbas': (NavSatStatus.STATUS_SBAS_FIX, (1.0, 2.0)),
    'gbas': (NavSatStatus.STATUS_GBAS_FIX, (0.02, 0.05)),
}


def reject_unknown_fix(params) -> SetParametersResult:
    """on_set_parameters callback: refuse a `fix` that is not one of FIXES."""
    for param in params:
        if param.name == FIX_PARAMETER and param.value not in FIXES:
            return SetParametersResult(
                successful=False, reason=f'fix must be one of: {", ".join(FIXES)}'
            )
    return SetParametersResult(successful=True)


class VirtualGpsNode(Node):
    """Node /gps/<name>: publishes /gps/<name>/fix (sensor_msgs/NavSatFix) once a second.

    The `latitude`, `longitude` (degrees) and `altitude` (m) parameters are where it is. `fix` is
    the kind of fix it has: no_fix, fix (on its own), sbas (helped by satellites) or gbas
    (helped by a ground station, as RTK is). The fix sets the status it reports and the diagonal
    position covariance: about 3 m, 1 m and 2 cm across. Without a fix the position is NaN. The
    frame is <name>_gps. Setting `topic` moves the output.
    """

    def __init__(self, name: str = DEFAULT_GPS_NAME, **kwargs):
        super().__init__(name, namespace=GPS_NAMESPACE, **kwargs)
        self._frame_id = f'{name}_gps'
        for key, (lowest, highest, unit) in POSITION_RANGES.items():
            self.declare_parameter(
                key,
                DEFAULT_POSITION[key],
                ParameterDescriptor(
                    description=f'{key.capitalize()} in {unit}',
                    floating_point_range=[
                        FloatingPointRange(from_value=lowest, to_value=highest, step=0.0)
                    ],
                ),
            )
        self.declare_parameter(
            FIX_PARAMETER,
            'fix',
            ParameterDescriptor(description=f'Kind of fix: {", ".join(FIXES)}'),
        )
        self.declare_parameter(
            TOPIC_PARAMETER, DEFAULT_TOPIC, ParameterDescriptor(description='Output topic')
        )
        self.add_on_set_parameters_callback(reject_unknown_fix)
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
        self._publisher = self.create_publisher(NavSatFix, full_topic_name(self, topic), 10)

    def _publish(self):
        status, sigma = FIXES[self.get_parameter(FIX_PARAMETER).value]
        fix = NavSatFix()
        fix.header.stamp = self.get_clock().now().to_msg()
        fix.header.frame_id = self._frame_id
        fix.status.status = status
        fix.status.service = NavSatStatus.SERVICE_GPS
        if sigma is None:
            fix.latitude = fix.longitude = fix.altitude = math.nan
            fix.position_covariance_type = NavSatFix.COVARIANCE_TYPE_UNKNOWN
        else:
            fix.latitude = float(self.get_parameter('latitude').value)
            fix.longitude = float(self.get_parameter('longitude').value)
            fix.altitude = float(self.get_parameter('altitude').value)
            across, up = sigma
            fix.position_covariance = [
                across ** 2, 0.0, 0.0,
                0.0, across ** 2, 0.0,
                0.0, 0.0, up ** 2,
            ]
            fix.position_covariance_type = NavSatFix.COVARIANCE_TYPE_DIAGONAL_KNOWN
        self._publisher.publish(fix)


def main(args=None):
    rclpy.init(args=args)
    node = VirtualGpsNode()
    try:
        rclpy.spin(node)
    except KeyboardInterrupt:
        pass
    finally:
        node.destroy_node()
        rclpy.try_shutdown()
