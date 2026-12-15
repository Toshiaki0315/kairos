"""A system clock that is set back (by NTP, say) must not move a device the wrong way."""
import math

from rclpy.node import Node
from rclpy.parameter import Parameter
from rclpy.time import Time
from ros_helpers import spin_until
from sensor_msgs.msg import Imu, JointState
from std_msgs.msg import Float64, Int32

from kairos_nodes.bldc_motor import VirtualBldcMotorNode
from kairos_nodes.imu import VirtualImuNode
from kairos_nodes.linear_actuator import STROKE_M, VirtualLinearActuatorNode
from kairos_nodes.stepper import STEP_ANGLE, VirtualStepperNode

SET_BACK_NS = 5_000_000_000


class SetBackClock:
    """Stands in for the clock of `node`, and reads `back_ns` earlier than it."""

    def __init__(self, node):
        self._clock = node.get_clock()
        self.back_ns = 0
        node.get_clock = lambda: self

    def now(self):
        now = self._clock.now()
        return Time(nanoseconds=now.nanoseconds - self.back_ns, clock_type=now.clock_type)


class Probe(Node):
    """Records the messages of one topic, and sends on another."""

    def __init__(self, message_type, topic, command_type=None, command_topic=None):
        super().__init__('test_probe')
        self.messages = []
        self.create_subscription(message_type, topic, self.messages.append, 10)
        self.publisher = None
        if command_type is not None:
            self.publisher = self.create_publisher(command_type, command_topic, 10)

    def send(self, value):
        self.publisher.publish(self.publisher.msg_type(data=value))

    def positions(self):
        return [state.position[0] for state in self.messages]


def set_back_once(device, probe, is_moving, command=None):
    """Set the clock of `device` back while it moves, and wait for what it does next."""
    nodes = [device, probe]
    clock = SetBackClock(device)
    if command is not None:
        assert spin_until(nodes, lambda: probe.publisher.get_subscription_count() > 0)
        probe.send(command)
    assert spin_until(nodes, is_moving)
    clock.back_ns = SET_BACK_NS
    seen = len(probe.messages)
    assert spin_until(nodes, lambda: len(probe.messages) >= seen + 3)


def never_goes_back(values):
    return all(later >= earlier for earlier, later in zip(values, values[1:]))


def test_a_stepper_does_not_step_back_when_the_clock_is_set_back(ros):
    stepper = ros.add(VirtualStepperNode('table'))
    probe = ros.add(
        Probe(JointState, '/steppers/table/joint_states', Int32, '/steppers/table/steps')
    )

    set_back_once(
        stepper,
        probe,
        lambda: probe.messages and probe.positions()[-1] > 20 * STEP_ANGLE,
        command=1000,
    )

    assert never_goes_back(probe.positions()), probe.positions()


def test_a_bldc_motor_keeps_to_its_command_when_the_clock_is_set_back(ros):
    motor = ros.add(VirtualBldcMotorNode('wheel'))
    probe = ros.add(Probe(
        JointState, '/bldc_motors/wheel/joint_states', Float64, '/bldc_motors/wheel/command'
    ))

    set_back_once(
        motor, probe, lambda: probe.messages and probe.messages[-1].velocity[0] > 5.0, command=50.0
    )

    velocities = [state.velocity[0] for state in probe.messages]
    assert max(velocities) <= 50.0, velocities
    assert never_goes_back(probe.positions()), probe.positions()


def test_a_linear_actuator_stays_in_its_stroke_when_the_clock_is_set_back(ros):
    actuator = ros.add(VirtualLinearActuatorNode('lift'))
    probe = ros.add(Probe(
        JointState, '/linear_actuators/lift/joint_states',
        Float64, '/linear_actuators/lift/command',
    ))

    set_back_once(
        actuator, probe, lambda: probe.messages and probe.positions()[-1] > 0.01, command=STROKE_M
    )

    assert max(probe.positions()) <= STROKE_M, probe.positions()
    assert never_goes_back(probe.positions()), probe.positions()


def test_an_imu_does_not_turn_past_its_target_when_the_clock_is_set_back(ros):
    imu = ros.add(VirtualImuNode('body'))
    probe = ros.add(Probe(Imu, '/imus/body/data'))

    def yaw(message):
        # Level, so the quaternion is a turn about z alone.
        return math.degrees(2 * math.atan2(message.orientation.z, message.orientation.w))

    assert imu.set_parameters([Parameter('yaw', value=90.0)])[0].successful
    set_back_once(imu, probe, lambda: probe.messages and yaw(probe.messages[-1]) > 10.0)

    yaws = [yaw(message) for message in probe.messages]
    assert all(-1e-6 <= one <= 90.0 + 1e-6 for one in yaws), yaws
    assert never_goes_back(yaws), yaws
