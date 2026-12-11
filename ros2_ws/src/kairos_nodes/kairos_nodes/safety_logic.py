"""Pure decision logic of the safety controller, kept free of rclpy for easy testing."""
from collections.abc import Iterable, Mapping
import re
from typing import Optional

DEFAULT_THRESHOLD = 20.0
DEFAULT_CRUISE_SPEED = 0.5
DEFAULT_SENSOR_TIMEOUT = 1.0

_SENSOR_TOPIC = re.compile(r'^/sensors/([^/]+)/distance$')
# The receivers that take a Twist on <namespace>/<name>/cmd_vel: DC motors and diff drives.
_RECEIVER_TOPIC = re.compile(r'^(/motors|/diff_drives)/([^/]+)/cmd_vel$')


def compute_linear_x(
    distances: Iterable[float],
    enabled: bool = True,
    threshold: float = DEFAULT_THRESHOLD,
    cruise_speed: float = DEFAULT_CRUISE_SPEED,
    emergency_stop: bool = False,
) -> float:
    """Return the forward speed for the latest readings (cm) of all sensors.

    An emergency stop always wins. Otherwise the nearest obstacle decides. With
    no reading at all the path cannot be confirmed clear, so the motors stop.
    When the controller is disabled the robot keeps cruising, so learners can
    see what happens without the safety stop.
    """
    if emergency_stop:
        return 0.0
    if not enabled:
        return cruise_speed
    readings = list(distances)
    if not readings or min(readings) <= threshold:
        return 0.0
    return cruise_speed


def fresh_readings(readings: Mapping[str, tuple], now: float, timeout: float) -> list:
    """Values of {topic: (value, received_at)} received within the last `timeout` seconds.

    A sensor whose sender went quiet must not keep the path "clear" forever.
    """
    return [value for value, received_at in readings.values() if now - received_at <= timeout]


def sensor_name_from_topic(topic: str) -> Optional[str]:
    """'/sensors/<name>/distance' -> '<name>', otherwise None."""
    match = _SENSOR_TOPIC.match(topic)
    return match.group(1) if match else None


def receiver_from_topic(topic: str) -> Optional[tuple]:
    """'/motors/<name>/cmd_vel' or '/diff_drives/<name>/cmd_vel' -> (namespace, name), or None."""
    match = _RECEIVER_TOPIC.match(topic)
    return (match.group(1), match.group(2)) if match else None
