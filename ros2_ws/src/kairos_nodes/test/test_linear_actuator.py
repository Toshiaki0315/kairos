import math

import pytest
from rclpy.node import Node
from rclpy.parameter import Parameter
from ros_helpers import spin_until
from sensor_msgs.msg import JointState
from std_msgs.msg import Float64
from tf2_msgs.msg import TFMessage

from kairos_nodes.linear_actuator import BASE_FRAME, STROKE_M, VirtualLinearActuatorNode


class Probe(Node):
    """Records the actuator's JointState and frames, and sends it positions."""

    def __init__(self, command='/linear_actuators/lift/command'):
        super().__init__('test_probe')
        self.states = []
        self.frames = {}
        self.create_subscription(
            JointState, '/linear_actuators/lift/joint_states', self.states.append, 10
        )
        self.create_subscription(TFMessage, '/tf', self._on_tf, 10)
        self.publisher = self.create_publisher(Float64, command, 10)

    def _on_tf(self, msg):
        for transform in msg.transforms:
            self.frames[transform.child_frame_id] = transform

    def last(self):
        return self.states[-1] if self.states else None

    def at(self, position):
        """Return whether the last JointState puts the rod at `position` m."""
        return self.last() is not None and math.isclose(
            self.last().position[0], position, abs_tol=1e-9
        )

    def send(self, position):
        self.publisher.publish(Float64(data=position))


def wait_for_subscriber(nodes, probe):
    assert spin_until(nodes, lambda: probe.publisher.get_subscription_count() > 0)


def fast(name='lift'):
    return VirtualLinearActuatorNode(name, parameter_overrides=[Parameter('speed', value=0.1)])


def test_stroke_is_100_mm():
    assert STROKE_M == 0.1


def test_actuator_starts_retracted_and_names_its_prismatic_joint(ros):
    actuator = ros.add(VirtualLinearActuatorNode('lift'))
    probe = ros.add(Probe())
    assert actuator.get_fully_qualified_name() == '/linear_actuators/lift'

    assert spin_until([actuator, probe], lambda: probe.last() is not None)
    state = probe.last()
    assert list(state.name) == ['lift_joint']
    assert list(state.position) == [0.0]
    assert list(state.velocity) == [0.0]
    assert list(state.effort) == []
    assert state.header.stamp.sec > 0 or state.header.stamp.nanosec > 0


def test_actuator_extends_the_rod_at_its_speed(ros):
    actuator = ros.add(VirtualLinearActuatorNode('lift'))
    probe = ros.add(Probe())
    nodes = [actuator, probe]
    wait_for_subscriber(nodes, probe)
    assert actuator.get_parameter('speed').value == 0.02

    probe.send(0.03)

    # At 20 mm/s, 30 mm takes 1.5 s; on the way it moves at that speed.
    assert spin_until(
        nodes,
        lambda: probe.last() is not None
        and math.isclose(probe.last().velocity[0], 0.02, rel_tol=1e-6),
    )
    assert 0.0 < probe.last().position[0] < 0.03
    assert spin_until(nodes, lambda: probe.at(0.03), timeout=4.0)
    assert spin_until(nodes, lambda: probe.last().velocity[0] == 0.0)


def test_actuator_retracts_and_keeps_the_rod_within_its_stroke(ros):
    actuator = ros.add(fast())
    probe = ros.add(Probe())
    nodes = [actuator, probe]
    wait_for_subscriber(nodes, probe)

    probe.send(0.5)
    assert spin_until(nodes, lambda: probe.at(STROKE_M), timeout=3.0)

    probe.send(-1.0)
    assert spin_until(
        nodes,
        lambda: probe.last().velocity[0] < 0.0,
    )
    assert spin_until(nodes, lambda: probe.at(0.0), timeout=3.0)


def test_actuator_ignores_a_position_that_is_not_a_number(ros):
    actuator = ros.add(fast())
    probe = ros.add(Probe())
    nodes = [actuator, probe]
    wait_for_subscriber(nodes, probe)

    probe.send(0.04)
    assert spin_until(nodes, lambda: probe.at(0.04))
    probe.send(math.nan)
    count = len(probe.states)
    assert spin_until(nodes, lambda: len(probe.states) > count + 3)
    assert probe.at(0.04)


def test_actuator_publishes_a_body_frame_and_a_rod_frame_that_slides_along_x(ros):
    actuator = ros.add(fast())
    probe = ros.add(Probe())
    nodes = [actuator, probe]
    wait_for_subscriber(nodes, probe)

    assert spin_until(nodes, lambda: {'lift_body', 'lift_rod'} <= set(probe.frames))
    body, rod = probe.frames['lift_body'], probe.frames['lift_rod']
    assert body.header.frame_id == BASE_FRAME == 'base'
    assert rod.header.frame_id == 'lift_body'
    assert body.header.stamp.sec > 0

    probe.send(0.06)
    assert spin_until(nodes, lambda: probe.at(0.06))
    assert spin_until(
        nodes,
        lambda: math.isclose(probe.frames['lift_rod'].transform.translation.x, 0.06),
    )
    rod = probe.frames['lift_rod']
    # A prismatic joint: the rod slides, it does not turn.
    assert (rod.transform.translation.y, rod.transform.translation.z) == (0.0, 0.0)
    assert (rod.transform.rotation.z, rod.transform.rotation.w) == (0.0, 1.0)


@pytest.mark.parametrize(
    'name, value', [('speed', 0.0005), ('speed', 0.11), ('topic', 'bad name')]
)
def test_actuator_rejects_speeds_out_of_range_and_bad_topics(ros, name, value):
    actuator = ros.add(VirtualLinearActuatorNode('lift'))

    assert not actuator.set_parameters([Parameter(name, value=value)])[0].successful


def test_actuator_listens_to_another_topic_when_rewired(ros):
    actuator = ros.add(fast())
    probe = ros.add(Probe(command='/my_position'))
    nodes = [actuator, probe]

    assert actuator.set_parameters([Parameter('topic', value='/my_position')])[0].successful
    wait_for_subscriber(nodes, probe)
    probe.send(0.02)

    assert spin_until(nodes, lambda: probe.at(0.02))
