"""Helpers for the `topic` parameter that lets learners rewire a device at runtime."""
from rcl_interfaces.msg import SetParametersResult
from rclpy.expand_topic_name import expand_topic_name
from rclpy.node import Node
from rclpy.validate_full_topic_name import validate_full_topic_name

TOPIC_PARAMETER = 'topic'


def full_topic_name(node: Node, topic: str) -> str:
    """Expand '~' and relative names for `node`; raise ValueError for an invalid name."""
    try:
        full = expand_topic_name(topic, node.get_name(), node.get_namespace())
        validate_full_topic_name(full)
    except Exception as error:  # rclpy raises several types for bad names
        raise ValueError(f'invalid topic name: {topic!r}') from error
    return full


def reject_invalid_topic(node: Node, params, names=(TOPIC_PARAMETER,)) -> SetParametersResult:
    """on_set_parameters callback: refuse a topic parameter (`names`) that is not a valid name."""
    for param in params:
        if param.name in names:
            try:
                full_topic_name(node, param.value)
            except ValueError as error:
                return SetParametersResult(successful=False, reason=str(error))
    return SetParametersResult(successful=True)


def on_topic_changed(params, rewire, name=TOPIC_PARAMETER) -> None:
    """post_set_parameters callback: call rewire(new_topic) when parameter `name` changed."""
    for param in params:
        if param.name == name:
            rewire(param.value)
