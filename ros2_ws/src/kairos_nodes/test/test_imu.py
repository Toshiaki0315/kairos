import math

import pytest
from rclpy.node import Node
from rclpy.parameter import Parameter
from ros_helpers import spin_until
from sensor_msgs.msg import Imu

from kairos_nodes.imu import GRAVITY, quaternion_from_rpy, VirtualImuNode

HALF = math.sqrt(0.5)


class Probe(Node):
    """Records the Imu messages of one topic."""

    def __init__(self, topic='/imus/body/data'):
        super().__init__('test_probe')
        self.messages = []
        self.create_subscription(Imu, topic, self.messages.append, 10)

    def last(self):
        return self.messages[-1] if self.messages else None


def close(a, b, tol=1e-3):
    return all(math.isclose(x, y, abs_tol=tol) for x, y in zip(a, b))


def quaternion(message):
    o = message.orientation
    return (o.x, o.y, o.z, o.w)


def acceleration(message):
    a = message.linear_acceleration
    return (a.x, a.y, a.z)


@pytest.mark.parametrize(
    'rpy, expected',
    [
        ((0, 0, 0), (0, 0, 0, 1)),
        ((90, 0, 0), (HALF, 0, 0, HALF)),
        ((0, 90, 0), (0, HALF, 0, HALF)),
        ((0, 0, 90), (0, 0, HALF, HALF)),
        ((180, 0, 0), (1, 0, 0, 0)),
    ],
)
def test_quaternion_from_rpy_turns_about_x_then_y_then_z(rpy, expected):
    assert close(quaternion_from_rpy(*map(math.radians, rpy)), expected, 1e-9)


def test_a_level_imu_feels_only_gravity_and_says_how_sure_it_is(ros):
    imu = ros.add(VirtualImuNode('body'))
    probe = ros.add(Probe())
    assert imu.get_fully_qualified_name() == '/imus/body'

    assert spin_until([imu, probe], lambda: len(probe.messages) >= 2)
    message = probe.last()
    assert message.header.frame_id == 'body_imu'
    assert message.header.stamp.sec > 0 or message.header.stamp.nanosec > 0
    assert close(quaternion(message), (0, 0, 0, 1))
    assert close(acceleration(message), (0, 0, GRAVITY))
    av = message.angular_velocity
    assert close((av.x, av.y, av.z), (0, 0, 0))
    # Only the diagonal is set: the axes' errors are independent of each other.
    for covariance in (
        message.orientation_covariance,
        message.angular_velocity_covariance,
        message.linear_acceleration_covariance,
    ):
        assert all(covariance[i] > 0 for i in (0, 4, 8))
        assert all(covariance[i] == 0 for i in (1, 2, 3, 5, 6, 7))


def test_imu_turns_towards_a_new_roll_and_says_how_fast_it_turns(ros):
    imu = ros.add(VirtualImuNode('body'))
    probe = ros.add(Probe())

    assert imu.set_parameters([Parameter('roll', value=90.0)])[0].successful

    # On its way it turns about x at the turn rate, 90°/s.
    assert spin_until(
        [imu, probe],
        lambda: any(
            math.isclose(m.angular_velocity.x, math.radians(90), rel_tol=0.05)
            for m in probe.messages
        ),
    )
    # There, gravity pulls along +y and nothing turns any more.
    assert spin_until([imu, probe], lambda: close(quaternion(probe.last()), (HALF, 0, 0, HALF)))
    assert spin_until([imu, probe], lambda: probe.last().angular_velocity.x == 0.0)
    assert close(acceleration(probe.last()), (0, GRAVITY, 0))


def test_imu_started_tilted_is_already_there(ros):
    imu = ros.add(VirtualImuNode('body', parameter_overrides=[
        Parameter('pitch', value=30.0),
        Parameter('yaw', value=90.0),
    ]))
    probe = ros.add(Probe())

    assert spin_until([imu, probe], lambda: probe.last() is not None)
    message = probe.last()
    expected = quaternion_from_rpy(0.0, math.radians(30), math.radians(90))
    assert close(quaternion(message), expected)
    # Pitching nose up tips gravity towards -x. Yaw does not change what it feels.
    g = GRAVITY
    assert close(acceleration(message), (-g * 0.5, 0, g * math.cos(math.radians(30))))


@pytest.mark.parametrize(
    'name, value',
    [
        ('roll', 180.5),
        ('roll', -181.0),
        ('pitch', 90.5),
        ('pitch', -91.0),
        ('yaw', 200.0),
        ('topic', 'bad name'),
    ],
)
def test_imu_rejects_angles_out_of_range_and_bad_topics(ros, name, value):
    imu = ros.add(VirtualImuNode('body'))

    assert not imu.set_parameters([Parameter(name, value=value)])[0].successful


def test_imu_moves_its_output_when_the_topic_changes(ros):
    imu = ros.add(VirtualImuNode('body'))
    probe = ros.add(Probe(topic='/my_imu'))

    assert imu.set_parameters([Parameter('topic', value='/my_imu')])[0].successful

    assert spin_until([imu, probe], lambda: probe.last() is not None)
