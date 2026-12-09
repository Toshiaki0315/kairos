"""Virtual motor: follows the speed commands sent to it."""
import rclpy
from geometry_msgs.msg import Twist
from rclpy.node import Node

MOTOR_NAMESPACE = '/motors'
DEFAULT_MOTOR_NAME = 'main'


class VirtualMotorNode(Node):
    """Node /motors/<name>: subscribes to /motors/<name>/cmd_vel and keeps the latest linear.x."""

    def __init__(self, name: str = DEFAULT_MOTOR_NAME, **kwargs):
        super().__init__(name, namespace=MOTOR_NAMESPACE, **kwargs)
        self.linear_x = 0.0
        # "~/cmd_vel" expands to /motors/<name>/cmd_vel.
        self.create_subscription(Twist, '~/cmd_vel', self._on_cmd_vel, 10)

    def _on_cmd_vel(self, msg: Twist):
        if msg.linear.x != self.linear_x:
            self.get_logger().info(f'linear.x changed: {self.linear_x:.2f} -> {msg.linear.x:.2f}')
        self.linear_x = msg.linear.x


def main(args=None):
    rclpy.init(args=args)
    node = VirtualMotorNode()
    try:
        rclpy.spin(node)
    except KeyboardInterrupt:
        pass
    finally:
        node.destroy_node()
        rclpy.try_shutdown()
