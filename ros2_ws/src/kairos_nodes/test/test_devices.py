import pytest

from kairos_nodes.devices import check_add, check_remove, MAX_DEVICES_PER_KIND


@pytest.mark.parametrize('name', ['front', 'rear_2', 'a', 'x' * 16])
def test_accepts_valid_names(name):
    assert check_add('sensor', name, existing=[]) is None


@pytest.mark.parametrize(
    'name', ['', 'Front', '2front', 'front-left', 'x' * 17, '/front', 'front/left', ' front']
)
def test_rejects_invalid_names(name):
    assert 'name' in check_add('sensor', name, existing=[])


@pytest.mark.parametrize('kind', ['', 'sensors', 'camera', 'Motor'])
def test_rejects_unknown_kinds(kind):
    assert 'kind' in check_add(kind, 'front', existing=[])
    assert 'kind' in check_remove(kind, 'front', existing=['front'])


def test_rejects_duplicate_names_of_the_same_kind():
    assert 'already' in check_add('motor', 'left', existing=['left'])


def test_rejects_more_than_the_limit():
    existing = [f'm{i}' for i in range(MAX_DEVICES_PER_KIND)]
    assert 'limit' in check_add('motor', 'extra', existing=existing)


def test_remove_requires_an_existing_device():
    assert check_remove('sensor', 'front', existing=['front']) is None
    assert 'no sensor' in check_remove('sensor', 'rear', existing=['front'])


@pytest.mark.parametrize(
    'kind',
    [
        'switch', 'led', 'thermometer', 'light_sensor', 'converter', 'servo', 'buzzer',
        'ultrasonic', 'color_sensor', 'imu', 'lidar', 'gps', 'stepper', 'bldc_motor',
        'linear_actuator', 'diff_drive',
    ],
)
def test_newer_device_kinds_take_the_usual_names(kind):
    assert check_add(kind, 'door', existing=[]) is None
    assert 'name' in check_add(kind, 'Door', existing=[])


def test_the_safety_controller_is_a_device_of_kind_controller():
    assert check_add('controller', 'safety_controller', existing=[]) is None
    assert check_remove('controller', 'safety_controller', existing=['safety_controller']) is None


@pytest.mark.parametrize('name', ['front', 'controller', 'safety'])
def test_a_controller_must_be_named_safety_controller(name):
    assert 'safety_controller' in check_add('controller', name, existing=[])


def test_the_world_is_called_world_and_there_is_one():
    assert check_add('world', 'world', existing=[]) is None
    assert 'world' in check_add('world', 'room', existing=[])
    assert 'already' in check_add('world', 'world', existing=['world'])
    assert check_remove('world', 'world', existing=['world']) is None


def test_only_one_safety_controller_can_run():
    result = check_add('controller', 'safety_controller', existing=['safety_controller'])
    assert 'already' in result
