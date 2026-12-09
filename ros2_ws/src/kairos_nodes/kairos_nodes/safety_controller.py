"""/safety_controller: stops every motor when the nearest obstacle is too close."""
import rclpy
from geometry_msgs.msg import Twist
from rcl_interfaces.msg import ParameterDescriptor
from rclpy.node import Node
from std_msgs.msg import Float32

from kairos_nodes.safety_logic import (
    DEFAULT_CRUISE_SPEED,
    DEFAULT_THRESHOLD,
    compute_linear_x,
    motor_name_from_topic,
    sensor_name_from_topic,
)

DISCOVERY_PERIOD_S = 0.5
PUBLISH_RATE_HZ = 10.0


class SafetyControllerNode(Node):
    """Fans in every /sensors/<name>/distance and fans out to every /motors/<name>/cmd_vel.

    Sensors and motors can come and go at runtime, so the controller looks them up
    in the ROS graph every DISCOVERY_PERIOD_S: a sensor counts while its distance
    topic has a publisher, a motor while the node /motors/<name> subscribes to its
    cmd_vel topic.

    Parameters (changeable at runtime from the GUI):
      enabled (bool): when false the safety stop is bypassed.
      threshold (float): stop at or below this distance in cm.
      cruise_speed (float): linear.x sent when the path is clear.
    """

    def __init__(self, **kwargs):
        super().__init__('safety_controller', **kwargs)
        self.declare_parameter('enabled', True, ParameterDescriptor(description='Enable the safety stop'))
        self.declare_parameter('threshold', DEFAULT_THRESHOLD, ParameterDescriptor(description='Stop distance in cm'))
        self.declare_parameter(
            'cruise_speed', DEFAULT_CRUISE_SPEED, ParameterDescriptor(description='linear.x when clear')
        )
        self._sensor_subscriptions = {}
        self._latest_distances = {}
        self._motor_publishers = {}
        self.create_timer(DISCOVERY_PERIOD_S, self._discover)
        self.create_timer(1.0 / PUBLISH_RATE_HZ, self._publish)
        self._discover()

    def _discover(self):
        sensors = set()
        motors = set()
        for topic, _types in self.get_topic_names_and_types():
            sensor = sensor_name_from_topic(topic)
            if sensor and self.count_publishers(topic) > 0:
                sensors.add(sensor)
            motor = motor_name_from_topic(topic)
            if motor and self._motor_node_subscribes(motor, topic):
                motors.add(motor)

        for name in sensors - self._sensor_subscriptions.keys():
            self._sensor_subscriptions[name] = self.create_subscription(
                Float32, f'/sensors/{name}/distance', lambda msg, n=name: self._on_distance(n, msg), 10
            )
            self.get_logger().info(f'sensor added: {name}')
        for name in self._sensor_subscriptions.keys() - sensors:
            self.destroy_subscription(self._sensor_subscriptions.pop(name))
            self._latest_distances.pop(name, None)
            self.get_logger().info(f'sensor removed: {name}')

        for name in motors - self._motor_publishers.keys():
            self._motor_publishers[name] = self.create_publisher(Twist, f'/motors/{name}/cmd_vel', 10)
            self.get_logger().info(f'motor added: {name}')
        for name in self._motor_publishers.keys() - motors:
            self.destroy_publisher(self._motor_publishers.pop(name))
            self.get_logger().info(f'motor removed: {name}')

    def _motor_node_subscribes(self, name: str, topic: str) -> bool:
        # Only the node /motors/<name> counts. Observers such as rosbridge (which
        # subscribes to every topic the GUI draws) or `ros2 topic echo` must not, or
        # a removed motor's topic would be kept alive by our own publisher.
        return any(
            info.node_namespace == '/motors' and info.node_name == name
            for info in self.get_subscriptions_info_by_topic(topic)
        )

    def _on_distance(self, name: str, msg: Float32):
        if name in self._sensor_subscriptions:
            self._latest_distances[name] = msg.data

    def _publish(self):
        cmd = Twist()
        cmd.linear.x = compute_linear_x(
            self._latest_distances.values(),
            enabled=self.get_parameter('enabled').value,
            threshold=self.get_parameter('threshold').value,
            cruise_speed=self.get_parameter('cruise_speed').value,
        )
        for publisher in self._motor_publishers.values():
            publisher.publish(cmd)


def main(args=None):
    rclpy.init(args=args)
    node = SafetyControllerNode()
    try:
        rclpy.spin(node)
    except KeyboardInterrupt:
        pass
    finally:
        node.destroy_node()
        rclpy.try_shutdown()
