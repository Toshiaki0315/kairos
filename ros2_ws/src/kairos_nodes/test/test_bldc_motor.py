import math

import pytest
from rclpy.node import Node
from rclpy.parameter import Parameter
from ros_helpers import spin_until
from sensor_msgs.msg import JointState
from std_msgs.msg import Float64

from kairos_nodes.bldc_motor import MAX_VELOCITY, VirtualBldcMotorNode


class Probe(Node):
    """Records the motor's JointState and sends it velocity commands."""

    def __init__(self, command='/bldc_motors/wheel/command'):
        super().__init__('test_probe')
        self.states = []
        self.create_subscription(
            JointState, '/bldc_motors/wheel/joint_states', self.states.append, 10
        )
        self.publisher = self.create_publisher(Float64, command, 10)

    def last(self):
        return self.states[-1] if self.states else None

    def velocity(self):
        return self.last().velocity[0] if self.last() else None

    def runs_at(self, velocity):
        """Return whether the last JointState says it turns at `velocity` rad/s."""
        return self.last() is not None and math.isclose(
            self.velocity(), velocity, abs_tol=1e-9
        )

    def send(self, velocity):
        self.publisher.publish(Float64(data=velocity))


def wait_for_subscriber(nodes, probe):
    assert spin_until(nodes, lambda: probe.publisher.get_subscription_count() > 0)


def test_bldc_motor_starts_at_rest_and_names_its_joint(ros):
    motor = ros.add(VirtualBldcMotorNode('wheel'))
    probe = ros.add(Probe())
    assert motor.get_fully_qualified_name() == '/bldc_motors/wheel'

    assert spin_until([motor, probe], lambda: probe.last() is not None)
    state = probe.last()
    assert list(state.name) == ['wheel_joint']
    assert list(state.position) == [0.0]
    assert list(state.velocity) == [0.0]
    assert list(state.effort) == []
    assert state.header.stamp.sec > 0 or state.header.stamp.nanosec > 0


def test_bldc_motor_speeds_up_no_faster_than_its_acceleration_limit(ros):
    motor = ros.add(VirtualBldcMotorNode('wheel'))
    probe = ros.add(Probe())
    nodes = [motor, probe]
    wait_for_subscriber(nodes, probe)
    assert motor.get_parameter('max_acceleration').value == 20.0

    probe.send(10.0)

    # At 20 rad/s² it takes half a second to reach 10 rad/s, so the state lags the command.
    assert spin_until(nodes, lambda: probe.last() is not None and 0.0 < probe.velocity() < 10.0)
    assert spin_until(nodes, lambda: probe.runs_at(10.0), timeout=3.0)
    states = [s for s in probe.states if s.velocity[0] > 0.0]
    for before, after in zip(states, states[1:]):
        dt = (
            after.header.stamp.sec - before.header.stamp.sec
            + (after.header.stamp.nanosec - before.header.stamp.nanosec) / 1e9
        )
        # The stamps come from another clock than its time step, read a moment later.
        assert after.velocity[0] - before.velocity[0] <= 20.0 * (dt + 0.01)


def test_bldc_motor_turns_as_it_runs_and_slows_down_to_a_stop(ros):
    motor = ros.add(VirtualBldcMotorNode('wheel', parameter_overrides=[
        Parameter('max_acceleration', value=500.0),
    ]))
    probe = ros.add(Probe())
    nodes = [motor, probe]
    wait_for_subscriber(nodes, probe)

    probe.send(-30.0)
    assert spin_until(nodes, lambda: probe.runs_at(-30.0))
    position = probe.last().position[0]
    assert spin_until(nodes, lambda: probe.last().position[0] < position - 3.0)

    probe.send(0.0)
    assert spin_until(nodes, lambda: probe.runs_at(0.0))
    stopped = probe.last().position[0]
    assert spin_until(nodes, lambda: len(probe.states) > 3 and probe.runs_at(0.0))
    assert math.isclose(probe.last().position[0], stopped)


def test_bldc_motor_keeps_commands_within_its_top_speed(ros):
    motor = ros.add(VirtualBldcMotorNode('wheel', parameter_overrides=[
        Parameter('max_acceleration', value=500.0),
    ]))
    probe = ros.add(Probe())
    nodes = [motor, probe]
    wait_for_subscriber(nodes, probe)
    assert MAX_VELOCITY == 100.0

    probe.send(250.0)

    assert spin_until(nodes, lambda: probe.runs_at(MAX_VELOCITY), timeout=3.0)


def test_bldc_motor_ignores_a_command_that_is_not_a_number(ros):
    motor = ros.add(VirtualBldcMotorNode('wheel', parameter_overrides=[
        Parameter('max_acceleration', value=500.0),
    ]))
    probe = ros.add(Probe())
    nodes = [motor, probe]
    wait_for_subscriber(nodes, probe)

    probe.send(5.0)
    assert spin_until(nodes, lambda: probe.runs_at(5.0))
    probe.send(math.nan)
    count = len(probe.states)
    assert spin_until(nodes, lambda: len(probe.states) > count + 3)
    assert probe.runs_at(5.0)


@pytest.mark.parametrize(
    'name, value', [('max_acceleration', 0.5), ('max_acceleration', 501.0), ('topic', 'bad name')]
)
def test_bldc_motor_rejects_limits_out_of_range_and_bad_topics(ros, name, value):
    motor = ros.add(VirtualBldcMotorNode('wheel'))

    assert not motor.set_parameters([Parameter(name, value=value)])[0].successful


def test_bldc_motor_listens_to_another_topic_when_rewired(ros):
    motor = ros.add(VirtualBldcMotorNode('wheel', parameter_overrides=[
        Parameter('max_acceleration', value=500.0),
    ]))
    probe = ros.add(Probe(command='/my_command'))
    nodes = [motor, probe]

    assert motor.set_parameters([Parameter('topic', value='/my_command')])[0].successful
    wait_for_subscriber(nodes, probe)
    probe.send(7.0)

    assert spin_until(nodes, lambda: probe.runs_at(7.0))
