"""Pure decision logic of the safety controller, kept free of rclpy for easy testing."""
import re
from collections.abc import Iterable
from typing import Optional

DEFAULT_THRESHOLD = 20.0
DEFAULT_CRUISE_SPEED = 0.5

_SENSOR_TOPIC = re.compile(r'^/sensors/([^/]+)/distance$')
_MOTOR_TOPIC = re.compile(r'^/motors/([^/]+)/cmd_vel$')


def compute_linear_x(
    distances: Iterable[float],
    enabled: bool = True,
    threshold: float = DEFAULT_THRESHOLD,
    cruise_speed: float = DEFAULT_CRUISE_SPEED,
) -> float:
    """Return the forward speed for the latest readings (cm) of all sensors.

    The nearest obstacle decides. With no reading at all the path cannot be
    confirmed clear, so the motors stop. When the controller is disabled the
    robot keeps cruising, so learners can see what happens without the safety stop.
    """
    if not enabled:
        return cruise_speed
    readings = list(distances)
    if not readings or min(readings) <= threshold:
        return 0.0
    return cruise_speed


def sensor_name_from_topic(topic: str) -> Optional[str]:
    """'/sensors/<name>/distance' -> '<name>', otherwise None."""
    match = _SENSOR_TOPIC.match(topic)
    return match.group(1) if match else None


def motor_name_from_topic(topic: str) -> Optional[str]:
    """'/motors/<name>/cmd_vel' -> '<name>', otherwise None."""
    match = _MOTOR_TOPIC.match(topic)
    return match.group(1) if match else None
