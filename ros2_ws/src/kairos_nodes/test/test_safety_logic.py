import pytest

from kairos_nodes.safety_logic import compute_linear_x


@pytest.mark.parametrize('distance', [0.0, 10.0, 20.0])
def test_stops_at_or_below_threshold(distance):
    assert compute_linear_x(distance) == 0.0


@pytest.mark.parametrize('distance', [20.01, 25.0, 100.0])
def test_cruises_above_threshold(distance):
    assert compute_linear_x(distance) == 0.5


def test_disabled_controller_always_cruises():
    assert compute_linear_x(5.0, enabled=False) == 0.5


def test_custom_threshold_and_speed():
    assert compute_linear_x(30.0, threshold=40.0, cruise_speed=0.8) == 0.0
    assert compute_linear_x(50.0, threshold=40.0, cruise_speed=0.8) == 0.8
