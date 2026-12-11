"""Validation rules for adding and removing virtual devices, kept free of rclpy."""
from collections.abc import Collection
import re
from typing import Optional

KINDS = (
    'sensor', 'motor', 'switch', 'led', 'thermometer', 'light_sensor', 'converter', 'servo',
    'buzzer', 'ultrasonic', 'color_sensor', 'imu', 'lidar', 'gps', 'stepper', 'bldc_motor',
    'linear_actuator', 'diff_drive',
    'controller',
)
MAX_DEVICES_PER_KIND = 8
CONTROLLER_NAME = 'safety_controller'
_LIMITS = {'controller': 1}
_NAME = re.compile(r'^[a-z][a-z0-9_]{0,15}$')


def _check_kind(kind: str) -> Optional[str]:
    if kind not in KINDS:
        return f'unknown kind "{kind}" (expected one of: {", ".join(KINDS)})'
    return None


def check_add(kind: str, name: str, existing: Collection[str]) -> Optional[str]:
    """Return why a device cannot be added, or None when it can."""
    error = _check_kind(kind)
    if error:
        return error
    if kind == 'controller' and name != CONTROLLER_NAME:
        return f'invalid name "{name}": the only controller is "{CONTROLLER_NAME}"'
    if kind != 'controller' and not _NAME.match(name):
        return (
            f'invalid name "{name}": use 1-16 lowercase letters, digits or "_", '
            'starting with a letter'
        )
    if name in existing:
        return f'{kind} "{name}" already exists'
    limit = _LIMITS.get(kind, MAX_DEVICES_PER_KIND)
    if len(existing) >= limit:
        return f'cannot add more than {limit} {kind}s (limit reached)'
    return None


def check_remove(kind: str, name: str, existing: Collection[str]) -> Optional[str]:
    """Return why a device cannot be removed, or None when it can."""
    error = _check_kind(kind)
    if error:
        return error
    if name not in existing:
        return f'no {kind} named "{name}"'
    return None
