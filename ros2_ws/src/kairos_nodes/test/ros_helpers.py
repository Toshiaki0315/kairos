"""Helpers for in-process rclpy tests."""
import time

import rclpy
from rclpy.executors import SingleThreadedExecutor


def spin_until(nodes, condition, timeout=5.0):
    """Spin the given nodes until condition() is true; return whether it became true."""
    executor = SingleThreadedExecutor()
    for node in nodes:
        executor.add_node(node)
    deadline = time.monotonic() + timeout
    try:
        while time.monotonic() < deadline:
            if condition():
                return True
            executor.spin_once(timeout_sec=0.05)
        return condition()
    finally:
        for node in nodes:
            executor.remove_node(node)
        executor.shutdown()


class RosContext:
    """Initialises rclpy for one test and destroys created nodes afterwards."""

    def __init__(self):
        self.nodes = []

    def __enter__(self):
        rclpy.init()
        return self

    def add(self, node):
        self.nodes.append(node)
        return node

    def destroy(self, node):
        """Destroy a node before the test ends, e.g. to simulate a device being removed."""
        self.nodes.remove(node)
        node.destroy_node()

    def __exit__(self, *exc):
        for node in self.nodes:
            node.destroy_node()
        rclpy.shutdown()
