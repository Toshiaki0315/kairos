import math

import pytest
from rclpy.node import Node
from rclpy.parameter import Parameter
from ros_helpers import spin_until
from sensor_msgs.msg import JointState
from std_msgs.msg import Int32

from kairos_nodes.stepper import STEP_ANGLE, STEPS_PER_REVOLUTION, VirtualStepperNode


class Probe(Node):
    """Records the stepper's JointState and sends it steps."""

    def __init__(self, steps='/steppers/table/steps'):
        super().__init__('test_probe')
        self.states = []
        self.create_subscription(
            JointState, '/steppers/table/joint_states', self.states.append, 10
        )
        self.publisher = self.create_publisher(Int32, steps, 10)

    def last(self):
        return self.states[-1] if self.states else None

    def position(self):
        return self.last().position[0] if self.last() else None

    def at(self, steps):
        """Return whether the last JointState says it has counted to `steps`."""
        return self.last() is not None and math.isclose(self.position(), steps * STEP_ANGLE)

    def send(self, steps):
        self.publisher.publish(Int32(data=steps))


def wait_for_subscriber(nodes, probe):
    assert spin_until(nodes, lambda: probe.publisher.get_subscription_count() > 0)


def test_one_step_is_1_8_degrees():
    assert STEPS_PER_REVOLUTION == 200
    assert math.isclose(STEP_ANGLE, math.radians(1.8))


def test_stepper_starts_at_zero_and_names_its_joint(ros):
    stepper = ros.add(VirtualStepperNode('table'))
    probe = ros.add(Probe())
    assert stepper.get_fully_qualified_name() == '/steppers/table'

    assert spin_until([stepper, probe], lambda: probe.last() is not None)
    state = probe.last()
    assert list(state.name) == ['table_joint']
    assert list(state.position) == [0.0]
    assert list(state.velocity) == [0.0]
    assert list(state.effort) == []
    assert state.header.stamp.sec > 0 or state.header.stamp.nanosec > 0


def test_stepper_turns_the_steps_it_is_sent_at_its_step_rate(ros):
    stepper = ros.add(VirtualStepperNode('table'))
    probe = ros.add(Probe())
    nodes = [stepper, probe]
    wait_for_subscriber(nodes, probe)

    probe.send(STEPS_PER_REVOLUTION)

    # On its way it turns at 100 steps/s: 100 x 1.8° = 180°/s.
    assert spin_until(
        nodes,
        lambda: probe.last() is not None
        and math.isclose(probe.last().velocity[0], math.pi, rel_tol=1e-6),
    )
    # One revolution later it stops, having counted 200 steps.
    assert spin_until(nodes, lambda: probe.at(STEPS_PER_REVOLUTION), timeout=5.0)
    assert spin_until(nodes, lambda: probe.last().velocity[0] == 0.0)


def test_stepper_adds_up_the_steps_and_turns_back_for_negative_ones(ros):
    stepper = ros.add(VirtualStepperNode('table', parameter_overrides=[
        Parameter('step_rate', value=1000.0),
    ]))
    probe = ros.add(Probe())
    nodes = [stepper, probe]
    wait_for_subscriber(nodes, probe)

    probe.send(30)
    probe.send(20)
    assert spin_until(nodes, lambda: probe.at(50))

    probe.send(-80)
    assert spin_until(nodes, lambda: probe.at(-30))


def test_stepper_turns_faster_at_a_higher_step_rate(ros):
    stepper = ros.add(VirtualStepperNode('table'))
    probe = ros.add(Probe())
    nodes = [stepper, probe]
    wait_for_subscriber(nodes, probe)

    assert stepper.set_parameters([Parameter('step_rate', value=400.0)])[0].successful
    probe.send(STEPS_PER_REVOLUTION)

    assert spin_until(
        nodes,
        lambda: probe.last() is not None
        and math.isclose(probe.last().velocity[0], 400 * STEP_ANGLE, rel_tol=1e-6),
    )


@pytest.mark.parametrize(
    'name, value', [('step_rate', 0.5), ('step_rate', 1001.0), ('topic', 'bad name')]
)
def test_stepper_rejects_rates_out_of_range_and_bad_topics(ros, name, value):
    stepper = ros.add(VirtualStepperNode('table'))

    assert not stepper.set_parameters([Parameter(name, value=value)])[0].successful


def test_stepper_listens_to_another_topic_when_rewired(ros):
    stepper = ros.add(VirtualStepperNode('table', parameter_overrides=[
        Parameter('step_rate', value=1000.0),
    ]))
    probe = ros.add(Probe(steps='/my_steps'))
    nodes = [stepper, probe]

    assert stepper.set_parameters([Parameter('topic', value='/my_steps')])[0].successful
    wait_for_subscriber(nodes, probe)
    probe.send(10)

    assert spin_until(nodes, lambda: probe.at(10))
