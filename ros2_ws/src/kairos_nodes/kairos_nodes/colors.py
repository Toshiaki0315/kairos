"""The colors an LED gives off and a color sensor tells apart, as (r, g, b) from 0 to 1."""
from rcl_interfaces.msg import SetParametersResult

COLOR_PARAMETER = 'color'
# The colors a learner can pick for an LED, in the order the app lists them.
LED_COLORS = ('red', 'blue', 'green', 'yellow', 'orange', 'white')
COLORS = {
    'red': (1.0, 0.0, 0.0),
    'blue': (0.0, 0.0, 1.0),
    'green': (0.0, 1.0, 0.0),
    'yellow': (1.0, 1.0, 0.0),
    'orange': (1.0, 0.5, 0.0),
    'white': (1.0, 1.0, 1.0),
    # What a color sensor sees in front of a dark object, or an LED that is off.
    'black': (0.0, 0.0, 0.0),
}


def nearest_color(r: float, g: float, b: float) -> str:
    """Return the name of the color in COLORS nearest to (r, g, b)."""
    return min(
        COLORS,
        key=lambda name: sum((a - b_) ** 2 for a, b_ in zip(COLORS[name], (r, g, b))),
    )


def reject_unknown_color(params, allowed) -> SetParametersResult:
    """on_set_parameters callback: refuse a `color` that is not one of `allowed`."""
    for param in params:
        if param.name == COLOR_PARAMETER and param.value not in allowed:
            return SetParametersResult(
                successful=False, reason=f'color must be one of: {", ".join(allowed)}'
            )
    return SetParametersResult(successful=True)
