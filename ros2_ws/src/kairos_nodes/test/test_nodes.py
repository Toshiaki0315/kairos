import time

from geometry_msgs.msg import Twist
import pytest
from rclpy.node import Node
from rclpy.parameter import Parameter
from ros_helpers import spin_until
from std_msgs.msg import Bool, Float32

from kairos_nodes.diff_drive import VirtualDiffDriveNode
from kairos_nodes.distance_sensor import DistanceSensorNode
from kairos_nodes.safety_controller import SafetyControllerNode
from kairos_nodes.ultrasonic import VirtualUltrasonicNode
from kairos_nodes.virtual_motor import VirtualMotorNode


class Probe(Node):
    """Test node that records messages and can publish into the graph."""

    def __init__(
        self, distance_topic='/sensors/front/distance', cmd_vel_topic='/motors/main/cmd_vel'
    ):
        super().__init__('test_probe')
        self.distances = []
        self.cmd_vels = []
        self.create_subscription(
            Float32, distance_topic, lambda m: self.distances.append(m.data), 10
        )
        self.create_subscription(
            Twist, cmd_vel_topic, lambda m: self.cmd_vels.append(m.linear.x), 10
        )
        self.distance_pub = self.create_publisher(Float32, distance_topic, 10)
        self.cmd_vel_pub = self.create_publisher(Twist, cmd_vel_topic, 10)

    def publish_distance(self, value):
        self.distance_pub.publish(Float32(data=float(value)))


def with_distance(ros, name, distance):
    """Add a distance sensor that starts at the given distance."""
    overrides = [Parameter('distance', value=distance)]
    return ros.add(DistanceSensorNode(name, parameter_overrides=overrides))


def motor_with_timeout(seconds):
    return VirtualMotorNode('main', parameter_overrides=[Parameter('cmd_timeout', value=seconds)])


def drive(probe, linear_x):
    """Publish one command to /motors/main/cmd_vel; returns None so it can lead an `or`."""
    probe.cmd_vel_pub.publish(twist(linear_x))


def test_sensor_is_named_under_sensors_namespace(ros):
    sensor = ros.add(DistanceSensorNode('rear'))
    assert sensor.get_fully_qualified_name() == '/sensors/rear'


def test_sensor_publishes_on_its_own_distance_topic(ros):
    sensor = with_distance(ros, 'rear', 33.0)
    probe = ros.add(Probe(distance_topic='/sensors/rear/distance'))

    assert spin_until([sensor, probe], lambda: len(probe.distances) >= 2)
    assert probe.distances[-1] == 33.0


def test_motor_is_named_under_motors_namespace(ros):
    motor = ros.add(VirtualMotorNode('left'))
    assert motor.get_fully_qualified_name() == '/motors/left'


def test_motor_tracks_its_own_cmd_vel_topic(ros):
    left = ros.add(VirtualMotorNode('left'))
    right = ros.add(VirtualMotorNode('right'))
    probe = ros.add(Probe(cmd_vel_topic='/motors/left/cmd_vel'))

    def left_moving():
        msg = Twist()
        msg.linear.x = 0.5
        probe.cmd_vel_pub.publish(msg)
        return left.linear_x == 0.5

    assert spin_until([left, right, probe], left_moving)
    assert right.linear_x == 0.0


def test_sensor_publishes_its_distance_parameter(ros):
    sensor = with_distance(ros, 'front', 25.0)
    probe = ros.add(Probe())

    assert spin_until([sensor, probe], lambda: len(probe.distances) >= 2)
    assert probe.distances[-1] == 25.0


def test_sensor_publishes_new_value_after_parameter_change(ros):
    sensor = ros.add(DistanceSensorNode('front'))
    probe = ros.add(Probe())

    result = sensor.set_parameters([Parameter('distance', value=42.0)])[0]

    assert result.successful
    assert spin_until([sensor, probe], lambda: probe.distances and probe.distances[-1] == 42.0)


def test_sensor_rejects_distance_outside_slider_range(ros):
    sensor = ros.add(DistanceSensorNode('front'))

    result = sensor.set_parameters([Parameter('distance', value=150.0)])[0]

    assert not result.successful
    assert sensor.get_parameter('distance').value != 150.0


class MotorProbe(Node):
    """Records the linear.x sent to /motors/<name>/cmd_vel.

    By default it is named /motors/<name> so the controller takes it for that motor;
    with as_motor=False it is a plain observer such as rosbridge or `ros2 topic echo`.
    """

    def __init__(self, name, as_motor=True, namespace='/motors'):
        if as_motor:
            super().__init__(name, namespace=namespace)
        else:
            super().__init__(f'observer_{name}')
        self.values = []
        self.create_subscription(
            Twist, f'{namespace}/{name}/cmd_vel', lambda m: self.values.append(m.linear.x), 10
        )

    def last(self):
        return self.values[-1] if self.values else None


def sensor(ros, name, distance):
    return with_distance(ros, name, distance)


def test_safety_controller_cruises_when_path_is_clear(ros):
    controller = ros.add(SafetyControllerNode())
    front = sensor(ros, 'front', 80.0)
    motor = ros.add(MotorProbe('main'))

    assert spin_until([controller, front, motor], lambda: motor.last() == 0.5)


def test_safety_controller_stops_when_obstacle_is_close(ros):
    controller = ros.add(SafetyControllerNode())
    front = sensor(ros, 'front', 80.0)
    motor = ros.add(MotorProbe('main'))
    nodes = [controller, front, motor]
    assert spin_until(nodes, lambda: motor.last() == 0.5)

    front.set_parameters([Parameter('distance', value=15.0)])

    assert spin_until(nodes, lambda: motor.last() == 0.0)


def ultrasonic(ros, name, metres):
    overrides = [Parameter('distance', value=metres)]
    return ros.add(VirtualUltrasonicNode(name, parameter_overrides=overrides))


def test_safety_controller_reads_an_ultrasonic_sensor_in_metres(ros):
    controller = ros.add(SafetyControllerNode())
    sonar = ultrasonic(ros, 'front', 1.0)
    motor = ros.add(MotorProbe('main'))
    nodes = [controller, sonar, motor]
    assert spin_until(nodes, lambda: motor.last() == 0.5)

    # 0.15 m is 15 cm, within the 20 cm threshold.
    sonar.set_parameters([Parameter('distance', value=0.15)])
    assert spin_until(nodes, lambda: motor.last() == 0.0)

    # Nothing within its 4 m reach (+inf) is a clear path.
    sonar.set_parameters([Parameter('distance', value=4.5)])
    assert spin_until(nodes, lambda: motor.last() == 0.5)

    # Nearer than it can measure (-inf) is an obstacle.
    sonar.set_parameters([Parameter('distance', value=0.01)])
    assert spin_until(nodes, lambda: motor.last() == 0.0)

    ros.destroy(sonar)
    assert spin_until(
        [controller, motor], lambda: controller.count_subscribers('/ultrasonics/front/range') == 0
    )


def test_safety_controller_stops_without_sensors(ros):
    controller = ros.add(SafetyControllerNode())
    motor = ros.add(MotorProbe('main'))

    assert spin_until([controller, motor], lambda: len(motor.values) >= 3)
    assert set(motor.values) == {0.0}


def test_nearest_sensor_decides_and_removed_sensor_is_forgotten(ros):
    controller = ros.add(SafetyControllerNode())
    front = sensor(ros, 'front', 80.0)
    motor = ros.add(MotorProbe('main'))
    assert spin_until([controller, front, motor], lambda: motor.last() == 0.5)

    rear = sensor(ros, 'rear', 10.0)
    assert spin_until([controller, front, rear, motor], lambda: motor.last() == 0.0)

    ros.destroy(rear)
    assert spin_until([controller, front, motor], lambda: motor.last() == 0.5)


def test_safety_controller_commands_every_motor_on_its_own_topic(ros):
    controller = ros.add(SafetyControllerNode())
    front = sensor(ros, 'front', 80.0)
    left = ros.add(MotorProbe('left'))
    right = ros.add(MotorProbe('right'))

    assert spin_until(
        [controller, front, left, right], lambda: left.last() == 0.5 and right.last() == 0.5
    )


def test_an_observer_of_a_cmd_vel_topic_is_not_taken_for_a_motor(ros):
    # rosbridge subscribes to every topic the GUI draws; if that counted as a motor,
    # a removed motor's topic would be kept alive by the controller forever.
    controller = ros.add(SafetyControllerNode())
    front = sensor(ros, 'front', 80.0)
    motor = ros.add(MotorProbe('main'))
    observer = ros.add(MotorProbe('ghost', as_motor=False))

    assert spin_until([controller, front, motor, observer], lambda: len(motor.values) >= 10)
    assert observer.values == []


def test_safety_controller_drives_a_diff_drive_base_and_lets_go_once_it_is_gone(ros):
    controller = ros.add(SafetyControllerNode())
    front = sensor(ros, 'front', 80.0)
    base = ros.add(VirtualDiffDriveNode('base'))
    observer = ros.add(MotorProbe('base', as_motor=False, namespace='/diff_drives'))
    nodes = [controller, front, base, observer]

    assert spin_until(nodes, lambda: observer.last() == 0.5)

    ros.destroy(base)
    nodes = [controller, front, observer]
    assert spin_until(
        nodes, lambda: controller.count_publishers('/diff_drives/base/cmd_vel') == 0
    )


def test_an_observer_of_a_diff_drive_topic_is_not_taken_for_a_base(ros):
    controller = ros.add(SafetyControllerNode())
    front = sensor(ros, 'front', 80.0)
    motor = ros.add(MotorProbe('main'))
    observer = ros.add(MotorProbe('ghost', as_motor=False, namespace='/diff_drives'))

    assert spin_until([controller, front, motor, observer], lambda: len(motor.values) >= 10)
    assert observer.values == []


class Injector(Node):
    """Publishes arbitrary test messages, like the GUI's topic injector."""

    def __init__(self):
        super().__init__('test_injector')
        self._test_publishers = {}

    def send(self, topic, msg):
        if topic not in self._test_publishers:
            self._test_publishers[topic] = self.create_publisher(type(msg), topic, 10)
        self._test_publishers[topic].publish(msg)


def test_emergency_stop_stops_every_motor_even_when_disabled(ros):
    controller = ros.add(SafetyControllerNode())
    assert controller.set_parameters([Parameter('enabled', value=False)])[0].successful
    front = sensor(ros, 'front', 80.0)
    motor = ros.add(MotorProbe('main'))
    injector = ros.add(Injector())
    nodes = [controller, front, motor, injector]
    assert spin_until(nodes, lambda: motor.last() == 0.5)

    def stopped():
        injector.send('/emergency_stop', Bool(data=True))
        return motor.last() == 0.0

    assert spin_until(nodes, stopped)

    def released():
        injector.send('/emergency_stop', Bool(data=False))
        return motor.last() == 0.5

    assert spin_until(nodes, released)


def test_stale_sensor_readings_are_ignored(ros):
    controller = ros.add(
        SafetyControllerNode(parameter_overrides=[Parameter('sensor_timeout', value=0.3)])
    )
    motor = ros.add(MotorProbe('main'))
    injector = ros.add(Injector())
    nodes = [controller, motor, injector]

    def cruising():
        injector.send('/sensors/fake/distance', Float32(data=80.0))
        return motor.last() == 0.5

    assert spin_until(nodes, cruising)
    # The publisher still exists, but it stopped sending: the reading goes stale.
    assert spin_until(nodes, lambda: motor.last() == 0.0)


@pytest.mark.parametrize('stops', [False, True])
def test_one_silent_sensor_among_others_stops_the_motors_only_if_asked_to(ros, stops):
    controller = ros.add(
        SafetyControllerNode(
            parameter_overrides=[
                Parameter('sensor_timeout', value=0.3),
                Parameter('stop_on_silence', value=stops),
            ]
        )
    )
    rear = sensor(ros, 'rear', 80.0)
    motor = ros.add(MotorProbe('main'))
    injector = ros.add(Injector())
    nodes = [controller, rear, motor, injector]

    def cruising():
        injector.send('/sensors/front/distance', Float32(data=80.0))
        return motor.last() == 0.5 and controller.count_subscribers('/sensors/front/distance')

    assert spin_until(nodes, cruising)
    # The front sensor is still there, but says nothing more.
    assert spin_until(nodes, lambda: motor.last() == 0.0, timeout=1.5) == stops
    # It goes on once the sensor is back.
    assert spin_until(nodes, cruising)


def test_the_controller_drives_past_a_silent_sensor_by_default(ros):
    controller = ros.add(SafetyControllerNode())
    assert controller.get_parameter('stop_on_silence').value is False


def test_extra_sensor_topics_are_used_too(ros):
    controller = ros.add(SafetyControllerNode())
    motor = ros.add(MotorProbe('main'))
    injector = ros.add(Injector())
    nodes = [controller, motor, injector]

    def send_clear():
        injector.send('/my_custom_distance', Float32(data=80.0))
        return False

    spin_until(nodes, send_clear, timeout=1.0)
    assert set(motor.values) == {0.0}, 'a topic outside /sensors/* is not a sensor by default'

    assert controller.set_parameters(
        [Parameter('extra_sensor_topics', Parameter.Type.STRING_ARRAY, ['/my_custom_distance'])]
    )[0].successful

    def cruising():
        injector.send('/my_custom_distance', Float32(data=80.0))
        return motor.last() == 0.5

    assert spin_until(nodes, cruising)


def test_extra_sensor_topics_read_an_ultrasonic_sensor_in_metres(ros):
    controller = ros.add(
        SafetyControllerNode(
            parameter_overrides=[
                Parameter('extra_sensor_topics', Parameter.Type.STRING_ARRAY, ['/my_sonar'])
            ]
        )
    )
    motor = ros.add(MotorProbe('main'))
    assert spin_until([controller, motor], lambda: len(motor.values) >= 3)
    # Nobody sends on it yet, so the controller does not listen: in one process (the
    # device manager hosts devices and the controller) a sender of another type
    # could not be created on a topic it listens to.
    assert controller.count_subscribers('/my_sonar') == 0

    overrides = [Parameter('distance', value=1.0), Parameter('topic', value='/my_sonar')]
    sonar = ros.add(VirtualUltrasonicNode('front', parameter_overrides=overrides))
    nodes = [controller, sonar, motor]
    assert spin_until(nodes, lambda: motor.last() == 0.5)

    sonar.set_parameters([Parameter('distance', value=0.15)])
    assert spin_until(nodes, lambda: motor.last() == 0.0)

    # Once the sonar is gone the controller lets go, and a distance sensor taking the
    # topic over is read as Float32 (cm).
    ros.destroy(sonar)
    assert spin_until([controller, motor], lambda: controller.count_subscribers('/my_sonar') == 0)
    front = sensor(ros, 'front', 80.0)
    assert front.set_parameters([Parameter('topic', value='/my_sonar')])[0].successful
    assert spin_until([controller, front, motor], lambda: motor.last() == 0.5)


def test_a_sensor_topic_carrying_something_else_is_left_alone(ros):
    controller = ros.add(
        SafetyControllerNode(
            parameter_overrides=[
                Parameter('extra_sensor_topics', Parameter.Type.STRING_ARRAY, ['/my_switch'])
            ]
        )
    )
    motor = ros.add(MotorProbe('main'))
    injector = ros.add(Injector())
    nodes = [controller, motor, injector]

    def send():
        injector.send('/my_switch', Bool(data=True))
        injector.send('/sensors/odd/distance', Bool(data=True))
        return False

    spin_until(nodes, send, timeout=1.5)
    assert controller.count_subscribers('/my_switch') == 0
    assert controller.count_subscribers('/sensors/odd/distance') == 0
    assert set(motor.values) == {0.0}


def test_extra_motor_topics_receive_commands(ros):
    controller = ros.add(
        SafetyControllerNode(
            parameter_overrides=[
                Parameter('extra_motor_topics', Parameter.Type.STRING_ARRAY, ['/custom/cmd'])
            ]
        )
    )
    front = sensor(ros, 'front', 80.0)
    received = []
    listener = ros.add(Node('test_listener'))
    listener.create_subscription(Twist, '/custom/cmd', lambda m: received.append(m.linear.x), 10)

    assert spin_until([controller, front, listener], lambda: received and received[-1] == 0.5)


def test_disabled_safety_controller_ignores_obstacles(ros):
    controller = ros.add(SafetyControllerNode())
    assert controller.set_parameters([Parameter('enabled', value=False)])[0].successful
    front = sensor(ros, 'front', 5.0)
    motor = ros.add(MotorProbe('main'))

    assert spin_until([controller, front, motor], lambda: len(motor.values) >= 3)
    assert set(motor.values) == {0.5}


def test_motor_tracks_latest_cmd_vel(ros):
    motor = ros.add(VirtualMotorNode('main'))
    probe = ros.add(Probe())
    assert motor.linear_x == 0.0

    def motor_moving():
        msg = Twist()
        msg.linear.x = 0.5
        probe.cmd_vel_pub.publish(msg)
        return motor.linear_x == 0.5

    assert spin_until([motor, probe], motor_moving)


def twist(x):
    msg = Twist()
    msg.linear.x = x
    return msg


def test_motor_stops_by_itself_when_commands_stop(ros):
    motor = ros.add(motor_with_timeout(0.3))
    probe = ros.add(Probe())
    assert spin_until([motor, probe], lambda: drive(probe, 0.5) or motor.linear_x == 0.5)
    last_command = time.monotonic()

    assert spin_until([motor, probe], lambda: motor.linear_x == 0.0, timeout=2.0)
    assert time.monotonic() - last_command >= 0.25, 'it must wait for cmd_timeout before stopping'


def test_motor_keeps_running_while_commands_keep_coming(ros):
    motor = ros.add(motor_with_timeout(0.3))
    probe = ros.add(Probe())
    probe.create_timer(0.1, lambda: probe.cmd_vel_pub.publish(twist(0.5)))
    assert spin_until([motor, probe], lambda: motor.linear_x == 0.5)

    speeds = []
    spin_until([motor, probe], lambda: speeds.append(motor.linear_x) and False, timeout=1.0)

    assert set(speeds) == {0.5}


def test_motor_watchdog_waits_half_a_second_by_default_and_can_be_turned_off(ros):
    motor = ros.add(VirtualMotorNode('main'))
    assert motor.get_parameter('cmd_timeout').value == 0.5

    assert motor.set_parameters([Parameter('cmd_timeout', value=0.0)])[0].successful
    probe = ros.add(Probe())
    assert spin_until([motor, probe], lambda: drive(probe, 0.5) or motor.linear_x == 0.5)
    spin_until([motor, probe], lambda: False, timeout=1.0)

    assert motor.linear_x == 0.5


class SpeedProbe(Node):
    """Records what a motor reports on /motors/<name>/speed."""

    def __init__(self, name='main'):
        super().__init__('test_speed_probe')
        self.speeds = []
        self.create_subscription(
            Float32, f'/motors/{name}/speed', lambda m: self.speeds.append(m.data), 10
        )


def test_motor_reports_its_actual_speed_also_after_the_watchdog_stops_it(ros):
    motor = ros.add(motor_with_timeout(0.3))
    probe = ros.add(Probe())
    speed = ros.add(SpeedProbe())
    nodes = [motor, probe, speed]

    def reporting(value):
        return bool(speed.speeds) and speed.speeds[-1] == value

    assert spin_until(nodes, lambda: drive(probe, 0.5) or reporting(0.5))
    stopped = spin_until(nodes, lambda: reporting(0.0), timeout=2.0)
    assert stopped, 'without commands the reported speed must drop to 0'


def test_motor_reports_a_speed_that_follows_the_command_no_faster_than_its_limit(ros):
    motor = ros.add(VirtualMotorNode('main'))
    assert motor.get_parameter('max_acceleration').value == 0.0
    assert motor.set_parameters([Parameter('max_acceleration', value=1.0)])[0].successful
    probe = ros.add(Probe())
    speed = ros.add(SpeedProbe())
    nodes = [motor, probe, speed]

    def reporting(value):
        return bool(speed.speeds) and speed.speeds[-1] == value

    assert spin_until(nodes, lambda: drive(probe, 0.5) or reporting(0.5))
    between = [s for s in speed.speeds if 0.0 < s < 0.5]
    assert len(between) >= 3 and between == sorted(between), speed.speeds

    # Its watchdog stops it as gently.
    speed.speeds.clear()
    assert spin_until(nodes, lambda: reporting(0.0), timeout=3.0)
    assert len([s for s in speed.speeds if 0.0 < s < 0.5]) >= 3, speed.speeds


@pytest.mark.parametrize('value', [-0.1, 5.1])
def test_motor_rejects_an_acceleration_limit_out_of_range(ros, value):
    motor = ros.add(VirtualMotorNode('main'))

    assert not motor.set_parameters([Parameter('max_acceleration', value=value)])[0].successful


def test_motor_reports_its_speed_on_its_own_topic_after_a_remap(ros):
    motor = ros.add(VirtualMotorNode('main'))
    speed = ros.add(SpeedProbe())
    assert motor.set_parameters([Parameter('topic', value='/custom/cmd')])[0].successful

    assert spin_until([motor, speed], lambda: len(speed.speeds) >= 2)
    assert set(speed.speeds) == {0.0}


def test_motor_rejects_a_negative_cmd_timeout(ros):
    motor = ros.add(VirtualMotorNode('main'))
    result = motor.set_parameters([Parameter('cmd_timeout', value=-1.0)])[0]

    assert not result.successful
    assert 'cmd_timeout' in result.reason
    assert motor.get_parameter('cmd_timeout').value == 0.5


def test_sensor_topic_can_be_remapped_at_runtime(ros):
    sensor_node = with_distance(ros, 'front', 30.0)
    probe = ros.add(Probe(distance_topic='/my_custom_distance'))
    assert sensor_node.get_parameter('topic').value == '~/distance'

    result = sensor_node.set_parameters([Parameter('topic', value='/my_custom_distance')])[0]
    assert result.successful

    assert spin_until(
        [sensor_node, probe], lambda: probe.distances and probe.distances[-1] == 30.0
    )
    assert sensor_node.count_publishers('/sensors/front/distance') == 0


def test_sensor_rejects_an_invalid_topic_name(ros):
    sensor_node = ros.add(DistanceSensorNode('front'))
    for bad in ['', 'has space', '/trailing/']:
        assert not sensor_node.set_parameters([Parameter('topic', value=bad)])[0].successful
    assert sensor_node.get_parameter('topic').value == '~/distance'


def test_motor_topic_can_be_remapped_at_runtime(ros):
    motor = ros.add(VirtualMotorNode('main'))
    probe = ros.add(Probe(cmd_vel_topic='/custom/cmd'))
    assert motor.get_parameter('topic').value == '~/cmd_vel'

    assert motor.set_parameters([Parameter('topic', value='/custom/cmd')])[0].successful

    def moving():
        msg = Twist()
        msg.linear.x = 0.3
        probe.cmd_vel_pub.publish(msg)
        return motor.linear_x == 0.3

    assert spin_until([motor, probe], moving)
    assert motor.count_subscribers('/motors/main/cmd_vel') == 0
    assert not motor.set_parameters([Parameter('topic', value='bad name')])[0].successful


def test_remapped_sensor_is_dropped_until_the_controller_listens_to_it(ros):
    controller = ros.add(SafetyControllerNode())
    front = sensor(ros, 'front', 80.0)
    motor = ros.add(MotorProbe('main'))
    nodes = [controller, front, motor]
    assert spin_until(nodes, lambda: motor.last() == 0.5)

    assert front.set_parameters([Parameter('topic', value='/my_custom_distance')])[0].successful
    cut = spin_until(nodes, lambda: motor.last() == 0.0)
    assert cut, 'the wire is cut: no sensor reaches the controller'

    assert controller.set_parameters(
        [Parameter('extra_sensor_topics', Parameter.Type.STRING_ARRAY, ['/my_custom_distance'])]
    )[0].successful
    assert spin_until(nodes, lambda: motor.last() == 0.5)
