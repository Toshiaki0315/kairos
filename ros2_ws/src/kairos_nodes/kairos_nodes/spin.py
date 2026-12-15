"""What every node's executable does: start rclpy, run the node until Ctrl-C, and tidy up."""
from collections.abc import Callable

import rclpy
from rclpy.node import Node


def spin_node(make_node: Callable[[], Node], args=None):
    """Run the node `make_node` makes until it is interrupted; the `main` of a node."""
    rclpy.init(args=args)
    node = make_node()
    try:
        rclpy.spin(node)
    except KeyboardInterrupt:
        pass
    finally:
        node.destroy_node()
        rclpy.try_shutdown()
