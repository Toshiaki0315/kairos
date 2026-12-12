"""Validation rules for adding and removing virtual devices, kept free of rclpy."""
from collections.abc import Collection
import re
from typing import Optional

KINDS = (
    'sensor', 'motor', 'switch', 'led', 'thermometer', 'light_sensor', 'converter', 'servo',
    'buzzer', 'ultrasonic', 'color_sensor', 'imu', 'lidar', 'gps', 'stepper', 'bldc_motor',
    'linear_actuator', 'diff_drive',
    'controller', 'world',
)
MAX_DEVICES_PER_KIND = 8
CONTROLLER_NAME = 'safety_controller'
WORLD_NAME = 'world'
# The kinds there is one of, under a name of its own.
FIXED_NAMES = {'controller': CONTROLLER_NAME, 'world': WORLD_NAME}
_NAME = re.compile(r'^[a-z][a-z0-9_]{0,15}$')


def is_device_name(name: str) -> bool:
    return _NAME.match(name) is not None


def _check_kind(kind: str) -> Optional[str]:
    if kind not in KINDS:
        return f'unknown kind "{kind}" (expected one of: {", ".join(KINDS)})'
    return None


def check_add(kind: str, name: str, existing: Collection[str]) -> Optional[str]:
    """Return why a device cannot be added, or None when it can."""
    error = _check_kind(kind)
    if error:
        return error
    if kind in FIXED_NAMES and name != FIXED_NAMES[kind]:
        return f'invalid name "{name}": the only {kind} is "{FIXED_NAMES[kind]}"'
    if kind not in FIXED_NAMES and not is_device_name(name):
        return (
            f'invalid name "{name}": use 1-16 lowercase letters, digits or "_", '
            'starting with a letter'
        )
    if name in existing:
        return f'{kind} "{name}" already exists'
    limit = 1 if kind in FIXED_NAMES else MAX_DEVICES_PER_KIND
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
