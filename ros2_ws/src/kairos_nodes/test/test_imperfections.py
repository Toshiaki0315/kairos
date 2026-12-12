import math
import random

import pytest

from kairos_nodes.imperfections import add_noise, change_speed, DelayLine, Dropout


def test_a_speed_with_no_limit_is_the_wanted_one_at_once():
    assert change_speed(0.0, 0.5, limit=0.0, dt=0.1) == (0.5, 0.05)
    assert change_speed(0.5, -0.5, limit=0.0, dt=0.1) == (-0.5, -0.05)


def test_a_limited_speed_changes_no_faster_and_covers_what_it_averaged():
    speed, distance = change_speed(0.0, 0.5, limit=1.0, dt=0.1)

    assert math.isclose(speed, 0.1)
    assert math.isclose(distance, 0.005)


def test_a_limited_speed_stays_at_the_wanted_one_once_it_is_there():
    # 0.05 s to get from 0.4 to 0.5 at 2 m/s², then 0.05 s at 0.5.
    speed, distance = change_speed(0.4, 0.5, limit=2.0, dt=0.1)

    assert speed == 0.5
    assert math.isclose(distance, 0.45 * 0.05 + 0.5 * 0.05)


@pytest.mark.parametrize('dt', [0.1, 0.07, 0.013])
def test_braking_takes_the_square_of_the_speed_over_twice_the_limit(dt):
    speed, total = 0.5, 0.0
    while speed > 0:
        speed, distance = change_speed(speed, 0.0, limit=0.5, dt=dt)
        total += distance

    assert math.isclose(total, 0.5 ** 2 / (2 * 0.5), rel_tol=1e-9)


def test_noise_spreads_as_widely_as_it_is_told():
    rng = random.Random(1)
    values = [add_noise(1.0, 0.02, rng) for _ in range(5000)]
    mean = sum(values) / len(values)

    assert math.isclose(mean, 1.0, abs_tol=0.002)
    spread = math.sqrt(sum((v - mean) ** 2 for v in values) / len(values))
    assert math.isclose(spread, 0.02, rel_tol=0.05)


def test_noise_leaves_alone_what_is_exact_or_was_not_measured():
    rng = random.Random(1)

    assert add_noise(1.0, 0.0, rng) == 1.0
    assert add_noise(math.inf, 0.1, rng) == math.inf


def test_noise_never_makes_a_distance_negative():
    rng = random.Random(1)

    assert min(add_noise(0.01, 0.2, rng) for _ in range(100)) == 0.0


def test_what_is_put_in_a_delay_line_comes_out_when_it_is_due():
    line = DelayLine()
    line.put('a', due=1.0)
    line.put('b', due=1.1)

    assert line.take(now=0.9) == []
    assert line.take(now=1.05) == ['a']
    assert not line.is_empty
    assert line.take(now=2.0) == ['b']
    assert line.is_empty


def test_a_delay_made_shorter_does_not_change_the_order():
    line = DelayLine()
    line.put('slow', due=2.0)
    line.put('fast', due=1.0)

    assert line.take(now=1.5) == []
    assert line.take(now=2.0) == ['slow', 'fast']


def test_a_delay_line_can_be_emptied():
    line = DelayLine()
    line.put('a', due=1.0)

    line.clear()

    assert line.is_empty and line.take(now=2.0) == []


def gaps_of(dropout, share, readings, count=20000):
    """Return how many of `count` readings got lost, and how long each gap was."""
    lost = [dropout.loses(share, readings) for _ in range(count)]
    gaps = []
    for before, now in zip([False, *lost], lost):
        if now and not before:
            gaps.append(0)
        if now:
            gaps[-1] += 1
    return sum(lost), gaps


@pytest.mark.parametrize('share', [0.1, 0.3, 0.8])
@pytest.mark.parametrize('readings', [1, 5, 20])
def test_as_many_readings_get_lost_as_told_however_long_the_gaps_are(share, readings):
    lost, gaps = gaps_of(Dropout(random.Random(1)), share, readings, count=600000)

    assert math.isclose(lost / 600000, share, rel_tol=0.05)
    # One gap can follow another at once, but none is shorter (the last may be cut off).
    assert min(gaps[:-1]) == readings
    assert all(gap % readings == 0 for gap in gaps[:-1])


def test_nothing_gets_lost_at_0_and_everything_at_1():
    assert gaps_of(Dropout(random.Random(1)), 0.0, 5) == (0, [])
    assert gaps_of(Dropout(random.Random(1)), 1.0, 5) == (20000, [20000])


def test_a_gap_ends_at_once_when_the_dropout_is_switched_off():
    dropout = Dropout(random.Random(1))
    assert dropout.loses(1.0, 20)

    assert not dropout.loses(0.0, 20)
    # It does not go on with the old gap when it is switched on again, either.
    assert not any(dropout.loses(1e-9, 20) for _ in range(20))


def test_a_gap_under_way_gets_no_longer_than_gaps_are_now():
    dropout = Dropout(random.Random(1))
    assert dropout.loses(1.0, 30)

    assert dropout.loses(1e-9, 2)
    assert dropout.loses(1e-9, 2)
    assert not dropout.loses(1e-9, 2)
