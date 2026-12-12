"""The timer whose beat can be moved."""
import time

from rclpy.node import Node
from ros_helpers import spin_until

from kairos_nodes.beat import Beat

PERIOD_S = 0.1


def test_a_beat_comes_after_the_shift_and_then_every_period_again(ros):
    node = ros.add(Node('drummer'))
    beats = []
    beat = Beat(node, PERIOD_S, lambda: beats.append(time.monotonic()))
    assert spin_until([node], lambda: len(beats) >= 2)

    # Twice in a row, as a run can begin before the beat that the last one moved.
    beat.shift(0.09)
    beat.shift(0.04)
    shifted = time.monotonic()
    beats.clear()

    assert spin_until([node], lambda: len(beats) >= 6)
    after = [at - shifted for at in beats]
    expected = [0.04 + i * PERIOD_S for i in range(6)]
    assert all(abs(a - e) < 0.03 for a, e in zip(after, expected)), after


def test_a_shift_of_nothing_beats_at_once_and_not_without_end(ros):
    node = ros.add(Node('drummer'))
    beats = []
    beat = Beat(node, PERIOD_S, lambda: beats.append(time.monotonic()))

    beat.shift(0.0)
    spin_until([node], lambda: False, timeout=0.35)

    assert 3 <= len(beats) <= 5
