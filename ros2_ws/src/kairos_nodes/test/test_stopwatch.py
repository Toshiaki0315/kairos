import pytest
from rclpy.time import Time

from kairos_nodes import stopwatch as module
from kairos_nodes.stopwatch import Stopwatch


class Owner:
    """Stands in for a node whose clock reads the given times (s), one after the other."""

    def __init__(self, *times):
        self._times = list(times)

    def get_clock(self):
        return self

    def now(self):
        return Time(nanoseconds=round(self._times.pop(0) * 1e9))


@pytest.fixture
def steady(monkeypatch):
    """Let the steady clock read the given times (s), one after the other."""
    def set_times(*times):
        left = list(times)
        monkeypatch.setattr(module.time, 'monotonic', lambda: left.pop(0))

    return set_times


def laps(stopwatch, count):
    return [stopwatch.lap()[1] for _ in range(count)]


def test_the_first_lap_is_as_long_as_told_and_the_next_ones_as_the_steady_clock_says(steady):
    steady(7.0, 7.25, 7.75)

    assert laps(Stopwatch(Owner(100.0, 100.25, 100.75), first=0.1), 3) == [0.1, 0.25, 0.5]


def test_a_lap_tells_what_time_the_node_has(steady):
    steady(7.0)

    now, _ = Stopwatch(Owner(100.0), first=0.1).lap()

    assert now.nanoseconds == 100_000_000_000


@pytest.mark.parametrize('to', [40.0, 160.0])
def test_a_lap_is_as_long_as_it_was_when_the_clock_of_the_node_is_set(steady, to):
    steady(7.0, 7.25, 7.75)

    assert laps(Stopwatch(Owner(100.0, to, to + 0.5), first=0.1), 3) == [0.1, 0.25, 0.5]


def test_a_lap_is_no_shorter_than_the_least_asked_for(steady):
    steady(7.0, 7.0, 7.5)

    stopwatch = Stopwatch(Owner(100.0, 100.0, 100.5), first=0.1, least=1e-6)

    assert laps(stopwatch, 3) == [0.1, 1e-6, 0.5]


def test_after_a_restart_the_next_lap_is_the_first_again(steady):
    steady(7.0, 14.0, 14.5)
    stopwatch = Stopwatch(Owner(100.0, 107.0, 107.5), first=0.1)
    stopwatch.lap()

    stopwatch.restart()

    assert laps(stopwatch, 2) == [0.1, 0.5]
