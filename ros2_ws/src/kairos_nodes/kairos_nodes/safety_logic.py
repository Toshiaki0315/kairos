"""Pure decision logic of the safety controller, kept free of rclpy for easy testing."""
from collections.abc import Iterable, Mapping
import math
import re
from typing import Optional

DEFAULT_THRESHOLD = 20.0
DEFAULT_CRUISE_SPEED = 0.5
DEFAULT_SENSOR_TIMEOUT = 1.0

_SENSOR_TOPIC = re.compile(r'^/sensors/([^/]+)/distance$')
_ULTRASONIC_TOPIC = re.compile(r'^/ultrasonics/([^/]+)/range$')
# The receivers that take a Twist on <namespace>/<name>/cmd_vel: DC motors and diff drives.
_RECEIVER_TOPIC = re.compile(r'^(/motors|/diff_drives)/([^/]+)/cmd_vel$')
# The messages read as a distance, the preferred one first.
_SENSOR_TYPES = (('sensor_msgs/msg/Range', 'range'), ('std_msgs/msg/Float32', 'float32'))


def compute_linear_x(
    distances: Iterable[float],
    enabled: bool = True,
    threshold: float = DEFAULT_THRESHOLD,
    cruise_speed: float = DEFAULT_CRUISE_SPEED,
    emergency_stop: bool = False,
    any_silent: bool = False,
) -> float:
    """Return the forward speed for the latest readings (cm) of all sensors.

    An emergency stop always wins. Otherwise the nearest obstacle decides. With
    no reading at all the path cannot be confirmed clear, so the motors stop. Nor can
    it with a silent sensor, as nobody else may look its way: any_silent stops as well.
    When the controller is disabled the robot keeps cruising, so learners can
    see what happens without the safety stop.
    """
    if emergency_stop:
        return 0.0
    if not enabled:
        return cruise_speed
    readings = list(distances)
    if any_silent or not readings or min(readings) <= threshold:
        return 0.0
    return cruise_speed


def fresh_readings(readings: Mapping[str, tuple], now: float, timeout: float) -> list:
    """Values of {topic: (value, received_at)} received within the last `timeout` seconds.

    A sensor whose sender went quiet must not keep the path "clear" forever.
    """
    return [value for value, received_at in readings.values() if now - received_at <= timeout]


def silent_sensors(
    topics: Iterable[str], readings: Mapping[str, tuple], now: float, timeout: float
) -> list:
    """Return those of `topics` without a reading in the last `timeout` seconds, in order.

    That includes a sensor that has not sent any yet.
    """
    return sorted(
        topic for topic in topics if topic not in readings or now - readings[topic][1] > timeout
    )


def sensor_name_from_topic(topic: str) -> Optional[str]:
    """'/sensors/<name>/distance' -> '<name>', otherwise None."""
    match = _SENSOR_TOPIC.match(topic)
    return match.group(1) if match else None


def ultrasonic_name_from_topic(topic: str) -> Optional[str]:
    """'/ultrasonics/<name>/range' -> '<name>', otherwise None."""
    match = _ULTRASONIC_TOPIC.match(topic)
    return match.group(1) if match else None


def range_to_cm(range_m: float) -> Optional[float]:
    """Convert a sensor_msgs/Range reading (m) to cm, as the distance sensors send; None if NaN.

    Following REP 117, +inf (nothing within reach) stays +inf, a clear path, and -inf
    (nearer than the sensor can measure) stays -inf, an obstacle.
    """
    if math.isnan(range_m):
        return None
    return range_m * 100.0


def distance_or_none(distance_cm: float) -> Optional[float]:
    """Return a Float32 reading (cm) as it is, or None if NaN, which is no reading.

    Left in, a NaN would hide every nearer obstacle: no comparison with it is true.
    """
    return None if math.isnan(distance_cm) else distance_cm


def sensor_types(publisher_types: Iterable[str]) -> list:
    """List what a sensor topic's senders publish: 'range', 'float32', both (in that order).

    Empty when nobody sends on the topic, or when it carries something else.
    """
    types = set(publisher_types)
    return [kind for name, kind in _SENSOR_TYPES if name in types]


def receiver_from_topic(topic: str) -> Optional[tuple]:
    """'/motors/<name>/cmd_vel' or '/diff_drives/<name>/cmd_vel' -> (namespace, name), or None."""
    match = _RECEIVER_TOPIC.match(topic)
    return (match.group(1), match.group(2)) if match else None
