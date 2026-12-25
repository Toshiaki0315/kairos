import math

import pytest

from kairos_nodes.safety_logic import (
    compute_linear_x,
    distance_or_none,
    fresh_readings,
    range_to_cm,
    receiver_from_topic,
    sensor_name_from_topic,
    sensor_types,
    silent_sensors,
    ultrasonic_name_from_topic,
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


@pytest.mark.parametrize(
    ('topic', 'name'),
    [
        ('/ultrasonics/front/range', 'front'),
        ('/ultrasonics/front/distance', None),
        ('/sensors/front/range', None),
        ('/ultrasonics/a/b/range', None),
    ],
)
def test_ultrasonic_name_from_topic(topic, name):
    assert ultrasonic_name_from_topic(topic) == name


def test_range_to_cm_keeps_what_the_sensor_says_beyond_its_reach():
    assert range_to_cm(0.35) == pytest.approx(35.0)
    # REP 117: +inf is nothing within reach (clear), -inf nearer than it can measure (stop).
    assert range_to_cm(math.inf) == math.inf
    assert range_to_cm(-math.inf) == -math.inf
    assert compute_linear_x([range_to_cm(math.inf)]) == 0.5
    assert compute_linear_x([range_to_cm(-math.inf)]) == 0.0
    # Not a reading at all.
    assert range_to_cm(math.nan) is None


def test_a_sensor_topic_is_read_as_what_its_senders_send():
    assert sensor_types(['std_msgs/msg/Float32']) == ['float32']
    assert sensor_types(['sensor_msgs/msg/Range']) == ['range']
    # Nothing to read: nobody sends on it, or it carries something else.
    assert sensor_types([]) == []
    assert sensor_types(['std_msgs/msg/Bool']) == []


def test_a_sensor_topic_with_senders_of_two_types_can_be_read_as_either():
    both = ['std_msgs/msg/Float32', 'sensor_msgs/msg/Range', 'std_msgs/msg/Float32']
    assert sensor_types(both) == ['range', 'float32']


def test_emergency_stop_overrides_everything():
    assert compute_linear_x([80.0], emergency_stop=True) == 0.0
    assert compute_linear_x([80.0], enabled=False, emergency_stop=True) == 0.0


def test_fresh_readings_drops_values_older_than_the_timeout():
    readings = {'/a': (10.0, 100.0), '/b': (80.0, 99.4), '/c': (50.0, 98.0)}
    assert sorted(fresh_readings(readings, now=100.0, timeout=1.0)) == [10.0, 80.0]
    assert fresh_readings(readings, now=200.0, timeout=1.0) == []


def test_a_sensor_is_silent_once_its_last_reading_is_too_old_or_before_its_first():
    readings = {'/a': (10.0, 100.0), '/b': (80.0, 99.4), '/c': (50.0, 98.0)}
    topics = ['/c', '/d', '/a', '/b']
    assert silent_sensors(topics, readings, now=100.0, timeout=1.0) == ['/c', '/d']
    assert silent_sensors(['/a'], readings, now=100.0, timeout=1.0) == []
    assert silent_sensors([], {}, now=100.0, timeout=1.0) == []


def test_a_silent_sensor_stops_whatever_the_others_see_unless_disabled():
    assert compute_linear_x([80.0], any_silent=True) == 0.0
    assert compute_linear_x([80.0], any_silent=False) == 0.5
    assert compute_linear_x([80.0], enabled=False, any_silent=True) == 0.5
    assert compute_linear_x([], enabled=False, emergency_stop=True, any_silent=True) == 0.0


def test_a_distance_that_is_not_a_number_is_no_reading():
    assert distance_or_none(35.0) == 35.0
    # As with a Range: beyond reach either way is still a reading.
    assert distance_or_none(math.inf) == math.inf
    assert distance_or_none(-math.inf) == -math.inf
    assert distance_or_none(math.nan) is None
