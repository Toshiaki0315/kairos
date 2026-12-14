"""Helpers for in-process rclpy tests."""
import time

import rclpy
from rclpy.executors import SingleThreadedExecutor


# One executor for all the calls of a test. What a node began in one call (an action server
# carrying out a goal, say) belongs to the executor it began in: newer rclpy does not go on with
# it in another one, so a new executor for each call would leave it unfinished.
_executor = None
_executor_context = None


def _shared_executor():
    global _executor, _executor_context
    context = rclpy.get_default_context()
    if _executor is None or _executor_context is not context or not context.ok():
        _drop_executor()
        _executor = SingleThreadedExecutor()
        _executor_context = context
    return _executor


def _drop_executor():
    global _executor, _executor_context
    if _executor is not None:
        for node in _executor.get_nodes():
            _executor.remove_node(node)
        _executor.shutdown()
    _executor = None
    _executor_context = None


def spin_until(nodes, condition, timeout=5.0):
    """Spin the given nodes, and no others, until condition() is true; return whether it was."""
    executor = _shared_executor()
    for node in executor.get_nodes():
        if node not in nodes:
            executor.remove_node(node)
    for node in nodes:
        executor.add_node(node)
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if condition():
            return True
        executor.spin_once(timeout_sec=0.05)
    return condition()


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
        if _executor is not None:
            _executor.remove_node(node)
        node.destroy_node()

    def __exit__(self, *exc):
        _drop_executor()
        for node in self.nodes:
            node.destroy_node()
        rclpy.shutdown()
