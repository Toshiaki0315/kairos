from rclpy.time import Time

from kairos_nodes.stopwatch import Stopwatch


class Owner:
    """Stands in for a node whose clock reads the given times (s), one after the other."""

    def __init__(self, *times):
        self._times = list(times)

    def get_clock(self):
        return self

    def now(self):
        return Time(nanoseconds=round(self._times.pop(0) * 1e9))


def laps(stopwatch, count):
    return [stopwatch.lap()[1] for _ in range(count)]


def test_the_first_lap_is_as_long_as_told_and_the_next_ones_as_the_clock_says():
    stopwatch = Stopwatch(Owner(100.0, 100.25, 100.75), first=0.1)

    assert laps(stopwatch, 3) == [0.1, 0.25, 0.5]


def test_a_lap_tells_what_time_it_is():
    now, _ = Stopwatch(Owner(100.0), first=0.1).lap()

    assert now.nanoseconds == 100_000_000_000


def test_a_lap_is_never_negative_when_the_clock_is_set_back():
    stopwatch = Stopwatch(Owner(100.0, 95.0, 95.5), first=0.1)

    # No time at all for the lap the clock went back in, then from where it went back to.
    assert laps(stopwatch, 3) == [0.1, 0.0, 0.5]


def test_a_lap_is_no_shorter_than_the_least_asked_for():
    stopwatch = Stopwatch(Owner(100.0, 100.0, 99.0, 99.5), first=0.1, least=1e-6)

    assert laps(stopwatch, 4) == [0.1, 1e-6, 1e-6, 0.5]


def test_after_a_restart_the_next_lap_is_the_first_again():
    stopwatch = Stopwatch(Owner(100.0, 107.0, 107.5), first=0.1)
    stopwatch.lap()

    stopwatch.restart()

    assert laps(stopwatch, 2) == [0.1, 0.5]
