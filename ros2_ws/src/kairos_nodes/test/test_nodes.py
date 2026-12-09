from geometry_msgs.msg import Twist
from rclpy.node import Node
from rclpy.parameter import Parameter
from ros_helpers import spin_until
from std_msgs.msg import Float32

from kairos_nodes.distance_sensor import DistanceSensorNode
from kairos_nodes.safety_controller import SafetyControllerNode
from kairos_nodes.virtual_motor import VirtualMotorNode


class Probe(Node):
    """Test node that records messages and can publish into the graph."""

    def __init__(self, distance_topic='/sensors/front/distance', cmd_vel_topic='/motors/main/cmd_vel'):
        super().__init__('test_probe')
        self.distances = []
        self.cmd_vels = []
        self.create_subscription(Float32, distance_topic, lambda m: self.distances.append(m.data), 10)
        self.create_subscription(Twist, cmd_vel_topic, lambda m: self.cmd_vels.append(m.linear.x), 10)
        self.distance_pub = self.create_publisher(Float32, distance_topic, 10)
        self.cmd_vel_pub = self.create_publisher(Twist, cmd_vel_topic, 10)

    def publish_distance(self, value):
        self.distance_pub.publish(Float32(data=float(value)))


def test_sensor_is_named_under_sensors_namespace(ros):
    sensor = ros.add(DistanceSensorNode('rear'))
    assert sensor.get_fully_qualified_name() == '/sensors/rear'


def test_sensor_publishes_on_its_own_distance_topic(ros):
    sensor = ros.add(DistanceSensorNode('rear', parameter_overrides=[Parameter('distance', value=33.0)]))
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
    sensor = ros.add(DistanceSensorNode('front', parameter_overrides=[Parameter('distance', value=25.0)]))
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

    def __init__(self, name, as_motor=True):
        if as_motor:
            super().__init__(name, namespace='/motors')
        else:
            super().__init__(f'observer_{name}')
        self.values = []
        self.create_subscription(Twist, f'/motors/{name}/cmd_vel', lambda m: self.values.append(m.linear.x), 10)

    def last(self):
        return self.values[-1] if self.values else None


def sensor(ros, name, distance):
    return ros.add(DistanceSensorNode(name, parameter_overrides=[Parameter('distance', value=distance)]))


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

    assert spin_until([controller, front, left, right], lambda: left.last() == 0.5 and right.last() == 0.5)


def test_an_observer_of_a_cmd_vel_topic_is_not_taken_for_a_motor(ros):
    # rosbridge subscribes to every topic the GUI draws; if that counted as a motor,
    # a removed motor's topic would be kept alive by the controller forever.
    controller = ros.add(SafetyControllerNode())
    front = sensor(ros, 'front', 80.0)
    motor = ros.add(MotorProbe('main'))
    observer = ros.add(MotorProbe('ghost', as_motor=False))

    assert spin_until([controller, front, motor, observer], lambda: len(motor.values) >= 10)
    assert observer.values == []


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
