import pytest

from kairos_nodes.safety_logic import (
    compute_linear_x,
    fresh_readings,
    receiver_from_topic,
    sensor_name_from_topic,
)


@pytest.mark.parametrize('distance', [0.0, 10.0, 20.0])
def test_stops_at_or_below_threshold(distance):
    assert compute_linear_x([distance]) == 0.0


@pytest.mark.parametrize('distance', [20.01, 25.0, 100.0])
def test_cruises_above_threshold(distance):
    assert compute_linear_x([distance]) == 0.5


def test_nearest_sensor_decides():
    assert compute_linear_x([80.0, 10.0, 60.0]) == 0.0
    assert compute_linear_x([80.0, 30.0, 60.0]) == 0.5


def test_stops_when_no_sensor_reports():
    # Without any reading the path cannot be confirmed clear.
    assert compute_linear_x([]) == 0.0


def test_disabled_controller_always_cruises():
    assert compute_linear_x([5.0], enabled=False) == 0.5
    assert compute_linear_x([], enabled=False) == 0.5


def test_custom_threshold_and_speed():
    assert compute_linear_x([30.0], threshold=40.0, cruise_speed=0.8) == 0.0
    assert compute_linear_x([50.0], threshold=40.0, cruise_speed=0.8) == 0.8


@pytest.mark.parametrize(
    ('topic', 'name'),
    [
        ('/sensors/front/distance', 'front'),
        ('/sensors/rear_2/distance', 'rear_2'),
        ('/sensors/front/other', None),
        ('/sensors/a/b/distance', None),
        ('/motors/front/cmd_vel', None),
        ('/sensor/distance', None),
    ],
)
def test_sensor_name_from_topic(topic, name):
    assert sensor_name_from_topic(topic) == name


@pytest.mark.parametrize(
    ('topic', 'receiver'),
    [
        ('/motors/left/cmd_vel', ('/motors', 'left')),
        ('/diff_drives/base/cmd_vel', ('/diff_drives', 'base')),
        ('/motors/left/cmd_vel/extra', None),
        ('/diff_drives/base/odom', None),
        ('/sensors/left/cmd_vel', None),
        ('/bldc_motors/a/cmd_vel', None),
        ('/cmd_vel', None),
    ],
)
def test_receiver_from_topic(topic, receiver):
    assert receiver_from_topic(topic) == receiver


def test_emergency_stop_overrides_everything():
    assert compute_linear_x([80.0], emergency_stop=True) == 0.0
    assert compute_linear_x([80.0], enabled=False, emergency_stop=True) == 0.0


def test_fresh_readings_drops_values_older_than_the_timeout():
    readings = {'/a': (10.0, 100.0), '/b': (80.0, 99.4), '/c': (50.0, 98.0)}
    assert sorted(fresh_readings(readings, now=100.0, timeout=1.0)) == [10.0, 80.0]
    assert fresh_readings(readings, now=200.0, timeout=1.0) == []
