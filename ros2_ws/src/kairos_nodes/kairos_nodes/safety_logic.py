"""Pure decision logic of the safety controller, kept free of rclpy for easy testing."""

DEFAULT_THRESHOLD = 20.0
DEFAULT_CRUISE_SPEED = 0.5


def compute_linear_x(
    distance: float,
    enabled: bool = True,
    threshold: float = DEFAULT_THRESHOLD,
    cruise_speed: float = DEFAULT_CRUISE_SPEED,
) -> float:
    """Return the forward speed for the given obstacle distance in cm.

    When the controller is disabled the robot keeps cruising, so learners can
    see what happens without the safety stop.
    """
    if enabled and distance <= threshold:
        return 0.0
    return cruise_speed
