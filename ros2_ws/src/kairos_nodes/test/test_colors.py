import pytest

from kairos_nodes.colors import COLORS, LED_COLORS, nearest_color


def test_the_led_colors_are_the_six_a_learner_can_pick_and_black_is_only_for_objects():
    assert LED_COLORS == ('red', 'blue', 'green', 'yellow', 'orange', 'white')
    assert set(COLORS) == set(LED_COLORS) | {'black'}
    assert COLORS['orange'] == (1.0, 0.5, 0.0)
    assert COLORS['black'] == (0.0, 0.0, 0.0)


@pytest.mark.parametrize('name', sorted(COLORS))
def test_every_color_is_nearest_to_itself(name):
    assert nearest_color(*COLORS[name]) == name


@pytest.mark.parametrize(
    'rgb, name',
    [((0.9, 0.1, 0.05), 'red'), ((0.95, 0.6, 0.1), 'orange'), ((0.1, 0.05, 0.1), 'black')],
)
def test_a_color_in_between_is_named_after_the_nearest_one(rgb, name):
    assert nearest_color(*rgb) == name
