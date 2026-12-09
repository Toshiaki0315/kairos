from rclpy.node import Node
from rclpy.parameter import Parameter
from ros_helpers import spin_until
from std_msgs.msg import Bool

from kairos_nodes.led import VirtualLedNode
from kairos_nodes.switch import VirtualSwitchNode


class BoolProbe(Node):
    """Records the Bool messages on one topic and can publish on another."""

    def __init__(self, listen='/switches/door/pressed', send='/leds/desk/on'):
        super().__init__('test_bool_probe')
        self.values = []
        self.create_subscription(Bool, listen, lambda m: self.values.append(m.data), 10)
        self.publisher = self.create_publisher(Bool, send, 10)

    def last(self):
        return self.values[-1] if self.values else None


def test_switch_is_named_under_switches_and_starts_released(ros):
    switch = ros.add(VirtualSwitchNode('door'))
    probe = ros.add(BoolProbe())

    assert switch.get_fully_qualified_name() == '/switches/door'
    assert spin_until([switch, probe], lambda: len(probe.values) >= 2)
    assert set(probe.values) == {False}


def test_switch_publishes_true_while_pressed(ros):
    switch = ros.add(VirtualSwitchNode('door'))
    probe = ros.add(BoolProbe())

    assert switch.set_parameters([Parameter('pressed', value=True)])[0].successful

    assert spin_until([switch, probe], lambda: probe.last() is True)


def test_switch_output_can_be_remapped(ros):
    switch = ros.add(VirtualSwitchNode('door', parameter_overrides=[
        Parameter('pressed', value=True),
    ]))
    probe = ros.add(BoolProbe(listen='/my_button'))

    assert switch.set_parameters([Parameter('topic', value='/my_button')])[0].successful

    assert spin_until([switch, probe], lambda: probe.last() is True)
    assert switch.count_publishers('/switches/door/pressed') == 0
    assert not switch.set_parameters([Parameter('topic', value='bad name')])[0].successful


def test_led_is_named_under_leds_and_follows_its_input(ros):
    led = ros.add(VirtualLedNode('desk'))
    probe = ros.add(BoolProbe())
    assert led.get_fully_qualified_name() == '/leds/desk'
    assert led.on is False

    def send(value):
        probe.publisher.publish(Bool(data=value))

    assert spin_until([led, probe], lambda: send(True) or led.on)
    assert spin_until([led, probe], lambda: send(False) or not led.on)


def test_a_switch_lights_an_led_once_both_use_the_same_topic(ros):
    switch = ros.add(VirtualSwitchNode('door', parameter_overrides=[
        Parameter('pressed', value=True),
    ]))
    led = ros.add(VirtualLedNode('desk'))
    nodes = [switch, led]
    spin_until(nodes, lambda: False, timeout=0.3)
    assert led.on is False, 'different topic names: not connected'

    assert led.set_parameters([Parameter('topic', value='/switches/door/pressed')])[0].successful

    assert spin_until(nodes, lambda: led.on)
    assert led.count_subscribers('/leds/desk/on') == 0
