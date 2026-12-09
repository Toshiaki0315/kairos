import pytest

from kairos_nodes.safety_logic import compute_linear_x, motor_name_from_topic, sensor_name_from_topic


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
    ('topic', 'name'),
    [
        ('/motors/left/cmd_vel', 'left'),
        ('/motors/left/cmd_vel/extra', None),
        ('/sensors/left/cmd_vel', None),
        ('/cmd_vel', None),
    ],
)
def test_motor_name_from_topic(topic, name):
    assert motor_name_from_topic(topic) == name
