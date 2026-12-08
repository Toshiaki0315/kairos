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

    def __init__(self):
        super().__init__('test_probe')
        self.distances = []
        self.cmd_vels = []
        self.create_subscription(Float32, '/sensor/distance', lambda m: self.distances.append(m.data), 10)
        self.create_subscription(Twist, '/cmd_vel', lambda m: self.cmd_vels.append(m.linear.x), 10)
        self.distance_pub = self.create_publisher(Float32, '/sensor/distance', 10)
        self.cmd_vel_pub = self.create_publisher(Twist, '/cmd_vel', 10)

    def publish_distance(self, value):
        self.distance_pub.publish(Float32(data=float(value)))


def test_sensor_publishes_its_distance_parameter(ros):
    sensor = ros.add(DistanceSensorNode(parameter_overrides=[Parameter('distance', value=25.0)]))
    probe = ros.add(Probe())

    assert spin_until([sensor, probe], lambda: len(probe.distances) >= 2)
    assert probe.distances[-1] == 25.0


def test_sensor_publishes_new_value_after_parameter_change(ros):
    sensor = ros.add(DistanceSensorNode())
    probe = ros.add(Probe())

    result = sensor.set_parameters([Parameter('distance', value=42.0)])[0]

    assert result.successful
    assert spin_until([sensor, probe], lambda: probe.distances and probe.distances[-1] == 42.0)


def test_sensor_rejects_distance_outside_slider_range(ros):
    sensor = ros.add(DistanceSensorNode())

    result = sensor.set_parameters([Parameter('distance', value=150.0)])[0]

    assert not result.successful
    assert sensor.get_parameter('distance').value != 150.0


def test_safety_controller_stops_when_obstacle_is_close(ros):
    controller = ros.add(SafetyControllerNode())
    probe = ros.add(Probe())

    def received_stop():
        probe.publish_distance(15.0)
        return 0.0 in probe.cmd_vels

    assert spin_until([controller, probe], received_stop)


def test_safety_controller_cruises_when_path_is_clear(ros):
    controller = ros.add(SafetyControllerNode())
    probe = ros.add(Probe())

    def received_cruise():
        probe.publish_distance(80.0)
        return 0.5 in probe.cmd_vels

    assert spin_until([controller, probe], received_cruise)


def test_disabled_safety_controller_ignores_obstacles(ros):
    controller = ros.add(SafetyControllerNode())
    probe = ros.add(Probe())
    assert controller.set_parameters([Parameter('enabled', value=False)])[0].successful

    def received_cruise():
        probe.publish_distance(5.0)
        return 0.5 in probe.cmd_vels

    assert spin_until([controller, probe], received_cruise)
    assert 0.0 not in probe.cmd_vels


def test_motor_tracks_latest_cmd_vel(ros):
    motor = ros.add(VirtualMotorNode())
    probe = ros.add(Probe())
    assert motor.linear_x == 0.0

    def motor_moving():
        msg = Twist()
        msg.linear.x = 0.5
        probe.cmd_vel_pub.publish(msg)
        return motor.linear_x == 0.5

    assert spin_until([motor, probe], motor_moving)
