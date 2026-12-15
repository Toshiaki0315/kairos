"""The helpers that keep a publisher or a subscription on the topic a parameter names."""
from rclpy.node import Node
from rclpy.parameter import Parameter
from ros_helpers import spin_until
from std_msgs.msg import Bool, Float32

from kairos_nodes.topics import follow_topic, RewirablePublisher, RewirableSubscription


class Probe(Node):
    """Sends on and listens to whatever topics a test asks for."""

    def __init__(self):
        super().__init__('test_probe')
        self.heard = []

    def listen(self, message_type, topic):
        self.create_subscription(message_type, topic, lambda m: self.heard.append(m.data), 10)


def device(ros, **topics):
    node = ros.add(Node('thing', namespace='/things'))
    for name, topic in topics.items():
        node.declare_parameter(name, topic)
    return node


def test_a_rewirable_publisher_sends_where_its_parameter_says_and_moves_with_it(ros):
    node = device(ros, topic='~/out')
    output = RewirablePublisher(node, Float32)
    probe = ros.add(Probe())
    probe.listen(Float32, '/elsewhere')
    assert node.count_publishers('/things/thing/out') == 1

    assert node.set_parameters([Parameter('topic', value='/elsewhere')])[0].successful

    assert node.count_publishers('/things/thing/out') == 0
    assert spin_until([node, probe], lambda: output.publish(Float32(data=1.5)) or probe.heard)
    assert probe.heard[0] == 1.5


def test_a_rewirable_subscription_listens_where_its_parameter_says_and_moves_with_it(ros):
    node = device(ros, input='~/in')
    heard, forgotten = [], []
    RewirableSubscription(
        node, Bool, lambda m: heard.append(m.data), 'input', lambda: forgotten.append(True)
    )
    probe = ros.add(Probe())
    sender = probe.create_publisher(Bool, '/elsewhere', 10)
    assert node.count_subscribers('/things/thing/in') == 1
    # Once when it began to listen, and once more for every move.
    assert forgotten == [True]

    assert node.set_parameters([Parameter('input', value='/elsewhere')])[0].successful

    assert node.count_subscribers('/things/thing/in') == 0
    assert forgotten == [True, True]
    assert spin_until([node, probe], lambda: sender.publish(Bool(data=True)) or heard)
    assert heard[0] is True


def test_a_rewirable_endpoint_refuses_a_name_that_is_not_one_and_stays_where_it_is(ros):
    node = device(ros, topic='~/out', other='~/other')
    RewirablePublisher(node, Float32)
    RewirablePublisher(node, Float32, 'other')

    for name in ('topic', 'other'):
        result = node.set_parameters([Parameter(name, value='not a topic')])[0]
        assert not result.successful and 'invalid topic name' in result.reason
    assert node.count_publishers('/things/thing/out') == 1
    assert node.count_publishers('/things/thing/other') == 1


def test_follow_topic_tells_the_topic_now_and_on_every_change(ros):
    node = device(ros, topic='~/out')
    told = []

    follow_topic(node, told.append)
    assert node.set_parameters([Parameter('topic', value='/elsewhere')])[0].successful
    assert not node.set_parameters([Parameter('topic', value='not a topic')])[0].successful

    assert told == ['~/out', '/elsewhere']


def test_a_rewirable_publisher_stays_where_it_was_when_the_new_topic_cannot_be_used(ros):
    # The refusal reads the graph, which may be a moment behind. If the new publisher then cannot
    # be made, the old one must still be there for the node's timer to send on.
    node = device(ros, topic='~/out')
    output = RewirablePublisher(node, Float32)
    probe = ros.add(Probe())
    probe.listen(Float32, '/things/thing/out')

    def fail(_full_topic):
        raise RuntimeError('Failed to create publisher')

    output._create = fail
    node.set_parameters([Parameter('topic', value='/elsewhere')])

    assert node.count_publishers('/things/thing/out') == 1
    assert spin_until([node, probe], lambda: output.publish(Float32(data=2.5)) or probe.heard)
