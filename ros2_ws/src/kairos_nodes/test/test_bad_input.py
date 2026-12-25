"""What a learner can type or send by mistake must not take the devices down or blind them."""
import math

from geometry_msgs.msg import Twist
import pytest
from rclpy.context import Context
from rclpy.node import Node
from rclpy.parameter import Parameter
from ros_helpers import spin_until
from sensor_msgs.msg import Range
from std_msgs.msg import Bool, Float32
from test_device_manager import Harness

from kairos_nodes.distance_sensor import DistanceSensorNode
from kairos_nodes.led import VirtualLedNode
from kairos_nodes.safety_controller import SafetyControllerNode
from kairos_nodes.servo import VirtualServoNode
from kairos_nodes.switch import VirtualSwitchNode
from kairos_nodes.topics import on_topic_changed
from kairos_nodes.virtual_motor import VirtualMotorNode

DISTANCE = '/sensors/front/distance'


def carries_float32(node):
    types = dict(node.get_topic_names_and_types()).get(DISTANCE, [])
    return 'std_msgs/msg/Float32' in types


def test_a_listener_refuses_a_topic_that_carries_another_type(ros):
    # In one process rclpy cannot listen for Bool where Float32 is sent: creating the
    # subscription raised, after the old one was gone, and took every device down.
    sensor = ros.add(DistanceSensorNode('front'))
    led = ros.add(VirtualLedNode('desk'))
    assert spin_until([sensor, led], lambda: carries_float32(led))

    result = led.set_parameters([Parameter('topic', value=DISTANCE)])[0]

    assert not result.successful
    assert 'std_msgs/msg/Float32' in result.reason
    assert led.get_parameter('topic').value == '~/on'
    assert led.count_subscribers('/leds/desk/on') == 1, 'it still listens where it did'


def test_a_sender_refuses_a_topic_that_carries_another_type(ros):
    sensor = ros.add(DistanceSensorNode('front'))
    switch = ros.add(VirtualSwitchNode('door'))
    assert spin_until([sensor, switch], lambda: carries_float32(switch))

    result = switch.set_parameters([Parameter('topic', value=DISTANCE)])[0]

    assert not result.successful
    assert switch.count_publishers('/switches/door/pressed') == 1


def test_a_topic_of_the_same_type_is_still_accepted(ros):
    sensor = ros.add(DistanceSensorNode('front'))
    other = ros.add(DistanceSensorNode('rear'))
    assert spin_until([sensor, other], lambda: carries_float32(other))

    assert other.set_parameters([Parameter('topic', value=DISTANCE)])[0].successful
    assert other.count_publishers(DISTANCE) == 2


def test_a_rewiring_that_fails_does_not_raise():
    # The check above reads the graph, which may lag. A failure after it must not leave the
    # callback, or the executor all the devices share stops.
    def rewire(_topic):
        raise RuntimeError('Failed to create subscription')

    on_topic_changed([Parameter('topic', value='/somewhere')], rewire)


def test_the_manager_says_why_a_device_could_not_be_started(ros):
    harness = Harness(ros)
    try:
        sensor = harness.hosted('/sensors/front')
        assert sensor.set_parameters([Parameter('topic', value='/leds/desk/on')])[0].successful
        assert harness.spin_until(
            lambda: dict(harness.client.get_topic_names_and_types()).get('/leds/desk/on')
        )

        # The LED listens for Bool on /leds/desk/on, where the sensor now sends Float32.
        response = harness.add_device('led', 'desk')

        assert not response.success
        assert 'led' in response.message
        assert '/leds/desk' not in harness.hosted_names()
        assert harness.add_device('switch', 'door').success, 'the manager goes on'
    finally:
        harness.shutdown()


def test_the_controller_skips_a_motor_topic_that_carries_another_type(ros):
    sensor = ros.add(DistanceSensorNode('front'))
    controller = ros.add(SafetyControllerNode())
    nodes = [sensor, controller]
    assert spin_until(nodes, lambda: carries_float32(controller))

    assert controller.set_parameters(
        [Parameter('extra_motor_topics', value=[DISTANCE])]
    )[0].successful
    spin_until(nodes, lambda: False, timeout=1.2)  # two rounds of looking for devices

    assert controller.count_publishers(DISTANCE) == 1, 'only the sensor sends there'


@pytest.fixture
def stranger():
    """Give a node like one in another process: it can send any type on any topic.

    Within a process rclpy refuses a second type on a topic for one context, not for two.
    """
    context = Context()
    context.init()
    node = Node('test_stranger', context=context)
    yield node
    node.destroy_node()
    context.shutdown()


def listen_to_log(controller):
    """Collect what the controller logs as a warning or an error from here on."""
    said = []

    class Log:
        def info(self, _text):
            pass

        def warning(self, text):
            said.append(text)

        error = warning

    controller.get_logger = Log
    return said


def types_on(node, topic):
    return {info.topic_type for info in node.get_publishers_info_by_topic(topic)}


BOTH_TYPES = {'std_msgs/msg/Float32', 'sensor_msgs/msg/Range'}


def test_the_controller_goes_on_when_someone_sends_another_type_on_a_sensor_topic(ros, stranger):
    # It let go of the Float32 it read and listened for Range, which raised: every device
    # shares the executor with the controller, so all of them were gone.
    sensor = ros.add(DistanceSensorNode('front'))
    sensor.set_parameters([Parameter('distance', value=80.0)])
    motor = ros.add(VirtualMotorNode('main'))
    controller = ros.add(SafetyControllerNode())
    nodes = [sensor, motor, controller]
    assert spin_until(nodes, lambda: motor.linear_x == 0.5)
    said = listen_to_log(controller)

    stranger.create_publisher(Range, DISTANCE, 10)
    assert spin_until(nodes, lambda: types_on(controller, DISTANCE) == BOTH_TYPES)
    spin_until(nodes, lambda: False, timeout=1.7)  # three rounds of looking for devices

    assert motor.linear_x == 0.5, 'the sensor is still read'
    sensor.set_parameters([Parameter('distance', value=10.0)])
    assert spin_until(nodes, lambda: motor.linear_x == 0.0), 'and still stops the motor'
    assert len(said) == 1, 'said once, not at every round'
    assert DISTANCE in said[0] and 'Range' in said[0]


def test_the_controller_starts_though_two_types_are_sent_on_a_sensor_topic(ros, stranger):
    stranger.create_publisher(Range, DISTANCE, 10)
    sensor = ros.add(DistanceSensorNode('front'))
    sensor.set_parameters([Parameter('distance', value=80.0)])
    motor = ros.add(VirtualMotorNode('main'))
    assert spin_until([sensor, motor], lambda: types_on(sensor, DISTANCE) == BOTH_TYPES)

    controller = ros.add(SafetyControllerNode())

    nodes = [sensor, motor, controller]
    assert spin_until(nodes, lambda: motor.linear_x == 0.5), 'it reads the type that it can'


def test_the_controller_reads_a_sensor_topic_as_soon_as_it_can(ros, stranger):
    # Someone in the controller's own process listens for another type there.
    blocker = ros.add(Node('test_blocker'))
    listening = blocker.create_subscription(Bool, DISTANCE, lambda _msg: None, 10)
    controller = ros.add(SafetyControllerNode())
    said = listen_to_log(controller)
    nodes = [blocker, controller]
    stranger.create_publisher(Float32, DISTANCE, 10)
    assert spin_until(nodes, lambda: said)
    spin_until(nodes, lambda: False, timeout=1.2)
    assert len(said) == 1, 'said once, not at every round'
    assert DISTANCE in said[0]

    blocker.destroy_subscription(listening)

    assert spin_until(nodes, lambda: controller.count_subscribers(DISTANCE) == 1)


def test_the_controller_changes_over_when_the_type_it_read_is_no_longer_sent(ros, stranger):
    motor = ros.add(VirtualMotorNode('main'))
    controller = ros.add(SafetyControllerNode())
    nodes = [motor, controller]
    in_cm = stranger.create_publisher(Float32, DISTANCE, 10)
    assert spin_until(nodes, lambda: in_cm.publish(Float32(data=80.0)) or motor.linear_x == 0.5)

    stranger.destroy_publisher(in_cm)
    in_metres = stranger.create_publisher(Range, DISTANCE, 10)
    reading = Range(min_range=0.02, max_range=4.0, range=0.8)
    spin_until(nodes, lambda: in_metres.publish(reading), timeout=2.0)

    assert spin_until(nodes, lambda: in_metres.publish(reading) or motor.linear_x == 0.5)
    reading.range = 0.1
    assert spin_until(nodes, lambda: in_metres.publish(reading) or motor.linear_x == 0.0)


@pytest.mark.parametrize('name', ['threshold', 'cruise_speed', 'sensor_timeout'])
@pytest.mark.parametrize('value', [math.nan, math.inf, -math.inf])
def test_the_controller_refuses_a_setting_that_is_no_number(ros, name, value):
    # A threshold of NaN made "nearer than the threshold" false for every reading, so the
    # controller drove on into the obstacle.
    controller = ros.add(SafetyControllerNode())
    before = controller.get_parameter(name).value

    result = controller.set_parameters([Parameter(name, value=value)])[0]

    assert not result.successful
    assert name in result.reason
    assert controller.get_parameter(name).value == before


@pytest.mark.parametrize('value', [math.nan, math.inf])
def test_motor_refuses_a_cmd_timeout_that_is_no_number(ros, value):
    # With NaN the motor never found the silence long enough, so it never stopped by itself.
    motor = ros.add(VirtualMotorNode('main'))

    result = motor.set_parameters([Parameter('cmd_timeout', value=value)])[0]

    assert not result.successful
    assert motor.get_parameter('cmd_timeout').value == 0.5


class Sender(Node):

    def __init__(self):
        super().__init__('test_bad_sender')
        self.cmd_vel = self.create_publisher(Twist, '/motors/main/cmd_vel', 10)
        self.angle = self.create_publisher(Float32, '/servos/arm/angle', 10)

    def drive(self, linear_x):
        message = Twist()
        message.linear.x = linear_x
        self.cmd_vel.publish(message)

    def turn(self, angle):
        self.angle.publish(Float32(data=angle))


@pytest.mark.parametrize('value', [math.nan, math.inf, -math.inf])
def test_motor_ignores_a_command_that_is_no_number(ros, value):
    motor = ros.add(VirtualMotorNode('main', parameter_overrides=[
        Parameter('cmd_timeout', value=0.0),
    ]))
    sender = ros.add(Sender())
    nodes = [motor, sender]
    assert spin_until(nodes, lambda: sender.drive(0.3) or motor.linear_x == 0.3)

    def send_both():
        sender.drive(value)
        sender.drive(0.3)
        return False

    spin_until(nodes, send_both, timeout=0.5)

    assert motor.linear_x == 0.3


def test_servo_ignores_an_angle_that_is_no_number(ros):
    # min() and max() pass NaN on, so the arm's angle became NaN and a goal after it never ended.
    servo = ros.add(VirtualServoNode('arm'))
    sender = ros.add(Sender())
    nodes = [servo, sender]
    assert spin_until(nodes, lambda: sender.turn(30.0) or servo.angle == 30.0)

    spin_until(nodes, lambda: sender.turn(math.nan), timeout=0.5)

    assert servo.angle == 30.0
