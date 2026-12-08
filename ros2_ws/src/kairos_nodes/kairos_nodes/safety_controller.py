"""/safety_controller: stops the motor when an obstacle is too close."""
import rclpy
from geometry_msgs.msg import Twist
from rcl_interfaces.msg import ParameterDescriptor
from rclpy.node import Node
from std_msgs.msg import Float32

from kairos_nodes.safety_logic import DEFAULT_CRUISE_SPEED, DEFAULT_THRESHOLD, compute_linear_x


class SafetyControllerNode(Node):
    """Subscribes to /sensor/distance and publishes /cmd_vel.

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
        self._publisher = self.create_publisher(Twist, '/cmd_vel', 10)
        self.create_subscription(Float32, '/sensor/distance', self._on_distance, 10)

    def _on_distance(self, msg: Float32):
        cmd = Twist()
        cmd.linear.x = compute_linear_x(
            msg.data,
            enabled=self.get_parameter('enabled').value,
            threshold=self.get_parameter('threshold').value,
            cruise_speed=self.get_parameter('cruise_speed').value,
        )
        self._publisher.publish(cmd)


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
