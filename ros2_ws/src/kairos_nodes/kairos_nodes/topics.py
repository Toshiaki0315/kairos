"""Helpers for the `topic` parameter that lets learners rewire a device at runtime."""
from rcl_interfaces.msg import SetParametersResult
from rclpy.expand_topic_name import expand_topic_name
from rclpy.logging import get_logger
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


def _type_name(message_type) -> str:
    """Name a message class as the graph does: std_msgs/msg/Bool."""
    return f"{message_type.__module__.split('.')[0]}/msg/{message_type.__name__}"


def _own_type(node: Node, full_topic: str):
    """Give the type `node` sends or listens for on `full_topic`, or None if it does neither."""
    for endpoint in [*node.publishers, *node.subscriptions]:
        if endpoint.topic_name == full_topic:
            return _type_name(endpoint.msg_type)
    return None


def _other_type_on(node: Node, param):
    """Give the types on the topic `param` names, if the node's own type is not among them."""
    if not node.has_parameter(param.name):
        return None
    own = _own_type(node, full_topic_name(node, node.get_parameter(param.name).value))
    types = dict(node.get_topic_names_and_types()).get(full_topic_name(node, param.value), [])
    return (own, types) if own and types and own not in types else None


def reject_invalid_topic(node: Node, params, names=(TOPIC_PARAMETER,)) -> SetParametersResult:
    """on_set_parameters callback: refuse a topic parameter (`names`) the node cannot use.

    That is a name that is not valid, and a topic that carries another type of message. All
    the devices run in one process, where rclpy cannot send or listen for one type on a topic
    that has another: creating the publisher or subscription raises, after the old one is gone.
    """
    for param in params:
        if param.name in names:
            try:
                other = _other_type_on(node, param)
            except ValueError as error:
                return SetParametersResult(successful=False, reason=str(error))
            if other:
                own, types = other
                return SetParametersResult(
                    successful=False,
                    reason=f'{param.value} carries {", ".join(types)}, not {own}',
                )
    return SetParametersResult(successful=True)


def on_topic_changed(params, rewire, name=TOPIC_PARAMETER) -> None:
    """post_set_parameters callback: call rewire(new_topic) when parameter `name` changed.

    A rewiring that fails is logged and goes no further: an exception that left this callback
    would end the executor that all the devices share. reject_invalid_topic refuses what is
    known to fail, but it reads the graph, which may be a moment behind.
    """
    for param in params:
        if param.name == name:
            try:
                rewire(param.value)
            except Exception as error:  # rclpy raises several types
                get_logger('kairos_nodes.topics').error(
                    f'could not use {param.value!r} for {name}: {error}'
                )


def follow_topic(node: Node, rewire, name=TOPIC_PARAMETER) -> None:
    """Call rewire(topic) with what parameter `name` says now, and again whenever it changes.

    A topic the node cannot use is refused, see reject_invalid_topic. The parameter has to be
    declared before.
    """
    node.add_on_set_parameters_callback(
        lambda params: reject_invalid_topic(node, params, (name,))
    )
    node.add_post_set_parameters_callback(
        lambda params: on_topic_changed(params, rewire, name)
    )
    rewire(node.get_parameter(name).value)


class _Rewirable:
    """What a node sends or listens with on the topic its parameter `name` says.

    Setting the parameter moves it there: a new one is made and the old one destroyed. With
    `on_rewire`, that is called after each move, for a node that has to forget what the old
    topic told it.
    """

    def __init__(self, node: Node, name: str, on_rewire=None):
        self._node = node
        self._on_rewire = on_rewire
        self._endpoint = None
        follow_topic(node, self._rewire, name)

    def _rewire(self, topic: str):
        # The new one first: if it cannot be made, the old one is still there to be used.
        endpoint = self._create(full_topic_name(self._node, topic))
        if self._endpoint is not None:
            self._destroy(self._endpoint)
        if self._on_rewire is not None:
            self._on_rewire()
        self._endpoint = endpoint


class RewirableSubscription(_Rewirable):
    """Calls `callback` with the messages on the topic the node's parameter `name` says."""

    def __init__(
        self, node: Node, message_type, callback, name=TOPIC_PARAMETER, on_rewire=None
    ):
        self._message_type = message_type
        self._callback = callback
        super().__init__(node, name, on_rewire)

    def _create(self, full_topic: str):
        return self._node.create_subscription(self._message_type, full_topic, self._callback, 10)

    def _destroy(self, subscription):
        self._node.destroy_subscription(subscription)


class RewirablePublisher(_Rewirable):
    """Sends on the topic the node's parameter `name` says."""

    def __init__(self, node: Node, message_type, name=TOPIC_PARAMETER, on_rewire=None):
        self._message_type = message_type
        super().__init__(node, name, on_rewire)

    def _create(self, full_topic: str):
        return self._node.create_publisher(self._message_type, full_topic, 10)

    def _destroy(self, publisher):
        self._node.destroy_publisher(publisher)

    def publish(self, message):
        self._endpoint.publish(message)
