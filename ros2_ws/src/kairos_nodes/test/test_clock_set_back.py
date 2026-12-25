"""A system clock that is set back (by NTP, say) must not move a device wrongly, or on and on."""
import math

from geometry_msgs.msg import Twist
from nav_msgs.msg import Odometry
import pytest
from rclpy.clock import ClockType
from rclpy.node import Node
from rclpy.parameter import Parameter
from rclpy.time import Time
from ros_helpers import spin_until
from sensor_msgs.msg import Imu, JointState
from std_msgs.msg import ColorRGBA, Float32, Float64, Int32, String

from kairos_nodes.bldc_motor import VirtualBldcMotorNode
from kairos_nodes.color_sensor import ColorSensorNode
from kairos_nodes.device_manager import DEVICE_FACTORIES
from kairos_nodes.diff_drive import VirtualDiffDriveNode
from kairos_nodes.imu import VirtualImuNode
from kairos_nodes.linear_actuator import STROKE_M, VirtualLinearActuatorNode
from kairos_nodes.safety_controller import SafetyControllerNode
from kairos_nodes.stepper import STEP_ANGLE, VirtualStepperNode
from kairos_nodes.virtual_motor import VirtualMotorNode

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


@pytest.mark.parametrize('kind', DEVICE_FACTORIES)
def test_no_timer_of_a_device_waits_for_the_system_clock(ros, kind):
    # A timer of the system clock does not fire again until that clock is back where it was: set
    # back by a minute, it would stop a device, its watchdog with it, for a minute.
    device = ros.add(DEVICE_FACTORIES[kind](*(() if kind == 'controller' else ('one',))))

    clocks = [timer.clock.clock_type for timer in device.timers]

    assert all(clock == ClockType.STEADY_TIME for clock in clocks), clocks


def goes_silent(nodes, probe, message, is_followed, has_ended):
    """Send until the first of `nodes` follows, set its clock back, and wait for the end."""
    clock = SetBackClock(nodes[0])

    def followed():
        probe.publisher.publish(message)
        return is_followed()

    assert spin_until(nodes, followed)
    # What was sent last must be there before: it would be as old as the clock says after.
    spin_until(nodes, lambda: False, timeout=0.2)
    assert is_followed()
    clock.back_ns = SET_BACK_NS
    return spin_until(nodes, has_ended, timeout=3.0)


def forward():
    message = Twist()
    message.linear.x = 0.5
    return message


def test_a_motor_stops_without_commands_when_the_clock_is_set_back(ros):
    motor = ros.add(VirtualMotorNode('main'))
    probe = ros.add(Probe(Float32, '/motors/main/speed', Twist, '/motors/main/cmd_vel'))

    assert goes_silent(
        [motor, probe], probe, forward(),
        lambda: motor.linear_x == 0.5, lambda: motor.linear_x == 0.0,
    )


def test_a_base_stops_without_commands_when_the_clock_is_set_back(ros):
    base = ros.add(VirtualDiffDriveNode('rover'))
    probe = ros.add(
        Probe(Odometry, '/diff_drives/rover/odom', Twist, '/diff_drives/rover/cmd_vel')
    )

    def goes_at(speed):
        return probe.messages and probe.messages[-1].twist.twist.linear.x == speed

    assert goes_silent([base, probe], probe, forward(), lambda: goes_at(0.5), lambda: goes_at(0.0))


def test_the_controller_drops_old_readings_when_the_clock_is_set_back(ros):
    controller = ros.add(SafetyControllerNode())
    motor = ros.add(VirtualMotorNode('main'))
    probe = ros.add(
        Probe(Twist, '/motors/main/cmd_vel', Float32, '/sensors/front/distance')
    )
    nodes = [controller, motor, probe]

    def commanded(speed):
        return probe.messages and probe.messages[-1].linear.x == speed

    assert goes_silent(
        nodes, probe, Float32(data=80.0), lambda: commanded(0.5), lambda: commanded(0.0)
    )


def test_a_color_sensor_sees_the_light_go_when_the_clock_is_set_back(ros):
    sensor = ros.add(ColorSensorNode('eye'))
    probe = ros.add(
        Probe(String, '/color_sensors/eye/name', ColorRGBA, '/color_sensors/eye/input')
    )

    def sees(name):
        return probe.messages and probe.messages[-1].data == name

    blue = ColorRGBA(b=1.0, a=1.0)
    assert goes_silent([sensor, probe], probe, blue, lambda: sees('blue'), lambda: sees('white'))
