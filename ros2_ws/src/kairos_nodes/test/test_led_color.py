from rclpy.node import Node
from rclpy.parameter import Parameter
from ros_helpers import spin_until
from std_msgs.msg import Bool, ColorRGBA

from kairos_nodes.led import VirtualLedNode


class LightProbe(Node):
    """Records the light an LED gives off, and can switch it."""

    def __init__(self):
        super().__init__('test_light_probe')
        self.lights = []
        self.create_subscription(ColorRGBA, '/leds/desk/light', self.lights.append, 10)
        self.switch = self.create_publisher(Bool, '/leds/desk/on', 10)

    def last(self):
        light = self.lights[-1] if self.lights else None
        return None if light is None else (light.r, light.g, light.b, light.a)


def test_an_led_is_red_by_default_and_gives_off_no_light_while_off(ros):
    led = ros.add(VirtualLedNode('desk'))
    probe = ros.add(LightProbe())

    assert led.get_parameter('color').value == 'red'
    assert spin_until([led, probe], lambda: probe.last() == (0.0, 0.0, 0.0, 1.0))


def test_an_led_gives_off_its_color_while_on(ros):
    led = ros.add(VirtualLedNode('desk'))
    probe = ros.add(LightProbe())

    assert spin_until(
        [led, probe],
        lambda: probe.switch.publish(Bool(data=True)) or probe.last() == (1.0, 0.0, 0.0, 1.0),
    )

    assert led.set_parameters([Parameter('color', value='orange')])[0].successful
    assert spin_until([led, probe], lambda: probe.last() == (1.0, 0.5, 0.0, 1.0))


def test_an_led_only_takes_the_six_colors(ros):
    led = ros.add(VirtualLedNode('desk'))

    for color in ('blue', 'green', 'yellow', 'white'):
        assert led.set_parameters([Parameter('color', value=color)])[0].successful
    for color in ('purple', 'black', 'Red', ''):
        assert not led.set_parameters([Parameter('color', value=color)])[0].successful
    assert led.get_parameter('color').value == 'white'
