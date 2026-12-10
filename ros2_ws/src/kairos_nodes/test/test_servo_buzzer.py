from rclpy.node import Node
from rclpy.parameter import Parameter
from ros_helpers import spin_until
from std_msgs.msg import Bool, Float32

from kairos_nodes.buzzer import VirtualBuzzerNode
from kairos_nodes.servo import VirtualServoNode


class Sender(Node):
    """Publishes Float32 and Bool messages on the given topics."""

    def __init__(self, floats='/servos/arm/angle', bools='/buzzers/alarm/on'):
        super().__init__('test_sender')
        self.floats = self.create_publisher(Float32, floats, 10)
        self.bools = self.create_publisher(Bool, bools, 10)

    def angle(self, value):
        self.floats.publish(Float32(data=value))

    def on(self, value):
        self.bools.publish(Bool(data=value))


def test_servo_is_named_under_servos_and_starts_centred(ros):
    servo = ros.add(VirtualServoNode('arm'))

    assert servo.get_fully_qualified_name() == '/servos/arm'
    assert servo.angle == 90.0


def test_servo_turns_to_the_angle_it_receives_within_0_to_180(ros):
    servo = ros.add(VirtualServoNode('arm'))
    sender = ros.add(Sender())
    nodes = [servo, sender]

    assert spin_until(nodes, lambda: sender.angle(30.0) or servo.angle == 30.0)
    assert spin_until(nodes, lambda: sender.angle(250.0) or servo.angle == 180.0)
    assert spin_until(nodes, lambda: sender.angle(-10.0) or servo.angle == 0.0)


class PositionProbe(Node):
    """Records what a servo reports on /servos/<name>/position."""

    def __init__(self, name='arm'):
        super().__init__('test_position_probe')
        self.positions = []
        self.create_subscription(
            Float32, f'/servos/{name}/position', lambda m: self.positions.append(m.data), 10
        )


def test_servo_reports_the_angle_its_arm_is_really_at(ros):
    servo = ros.add(VirtualServoNode('arm'))
    sender = ros.add(Sender())
    probe = ros.add(PositionProbe())
    nodes = [servo, sender, probe]

    def last():
        return probe.positions[-1] if probe.positions else None

    # Before any command the arm is centred, and the servo says so.
    assert spin_until(nodes, lambda: last() == 90.0)

    assert spin_until(nodes, lambda: sender.angle(30.0) or last() == 30.0)
    # A command past the end stop is reported as the angle the arm stopped at.
    assert spin_until(nodes, lambda: sender.angle(250.0) or last() == 180.0)


def test_servo_keeps_reporting_on_its_own_topic_after_its_input_is_remapped(ros):
    servo = ros.add(VirtualServoNode('arm'))
    sender = ros.add(Sender(floats='/sensors/front/distance'))
    probe = ros.add(PositionProbe())
    nodes = [servo, sender, probe]

    remap = Parameter('topic', value='/sensors/front/distance')
    assert servo.set_parameters([remap])[0].successful

    assert spin_until(nodes, lambda: sender.angle(50.0) or (probe.positions[-1:] == [50.0]))
    assert servo.count_publishers('/servos/arm/position') == 1


def test_servo_input_can_be_remapped(ros):
    servo = ros.add(VirtualServoNode('arm'))
    sender = ros.add(Sender(floats='/sensors/front/distance'))

    remap = Parameter('topic', value='/sensors/front/distance')
    assert servo.set_parameters([remap])[0].successful

    assert spin_until([servo, sender], lambda: sender.angle(50.0) or servo.angle == 50.0)
    assert servo.count_subscribers('/servos/arm/angle') == 0
    assert not servo.set_parameters([Parameter('topic', value='bad name')])[0].successful


def test_buzzer_is_named_under_buzzers_and_sounds_while_its_input_is_true(ros):
    buzzer = ros.add(VirtualBuzzerNode('alarm'))
    sender = ros.add(Sender())
    nodes = [buzzer, sender]
    assert buzzer.get_fully_qualified_name() == '/buzzers/alarm'
    assert buzzer.on is False

    assert spin_until(nodes, lambda: sender.on(True) or buzzer.on)
    assert spin_until(nodes, lambda: sender.on(False) or not buzzer.on)


def test_buzzer_input_can_be_remapped(ros):
    buzzer = ros.add(VirtualBuzzerNode('alarm'))
    sender = ros.add(Sender(bools='/switches/door/pressed'))

    remap = Parameter('topic', value='/switches/door/pressed')
    assert buzzer.set_parameters([remap])[0].successful

    assert spin_until([buzzer, sender], lambda: sender.on(True) or buzzer.on)
    assert buzzer.count_subscribers('/buzzers/alarm/on') == 0
