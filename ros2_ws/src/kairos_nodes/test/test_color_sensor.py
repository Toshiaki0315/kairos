import pytest
from rclpy.node import Node
from rclpy.parameter import Parameter
from ros_helpers import spin_until
from std_msgs.msg import Bool, ColorRGBA, String

from kairos_nodes.color_sensor import ColorSensorNode
from kairos_nodes.led import VirtualLedNode


class ColorProbe(Node):
    """Records what a color sensor sends: the color, and the name of the nearest one."""

    def __init__(self, color='/color_sensors/eye/color'):
        super().__init__('test_color_probe')
        self.colors = []
        self.names = []
        self.create_subscription(ColorRGBA, color, self.colors.append, 10)
        self.create_subscription(
            String, '/color_sensors/eye/name', lambda m: self.names.append(m.data), 10
        )
        self.led_switch = self.create_publisher(Bool, '/leds/desk/on', 10)

    def last_color(self):
        color = self.colors[-1] if self.colors else None
        return None if color is None else (color.r, color.g, color.b, color.a)

    def last_name(self):
        return self.names[-1] if self.names else None


def test_color_sensor_sends_the_color_of_the_object_in_front_of_it(ros):
    sensor = ros.add(ColorSensorNode('eye'))
    probe = ros.add(ColorProbe())
    assert sensor.get_fully_qualified_name() == '/color_sensors/eye'

    assert spin_until(
        [sensor, probe],
        lambda: probe.last_color() == (1.0, 1.0, 1.0, 1.0) and probe.last_name() == 'white',
    )

    assert sensor.set_parameters([Parameter('color', value='green')])[0].successful
    assert spin_until(
        [sensor, probe],
        lambda: probe.last_color() == (0.0, 1.0, 0.0, 1.0) and probe.last_name() == 'green',
    )


@pytest.mark.parametrize(
    'name, value',
    [('color', 'purple'), ('topic', 'bad name'), ('output_topic', 'bad name')],
)
def test_color_sensor_rejects_unknown_colors_and_bad_topics(ros, name, value):
    sensor = ros.add(ColorSensorNode('eye'))

    assert not sensor.set_parameters([Parameter(name, value=value)])[0].successful


def test_color_sensor_measures_the_light_of_an_led_once_wired_to_it(ros):
    sensor = ros.add(ColorSensorNode('eye'))
    led = ros.add(VirtualLedNode('desk'))
    probe = ros.add(ColorProbe())
    nodes = [sensor, led, probe]
    assert led.set_parameters([Parameter('color', value='blue')])[0].successful

    assert sensor.set_parameters([Parameter('topic', value='/leds/desk/light')])[0].successful

    # An LED that is off gives off no light: the sensor sees black.
    assert spin_until(nodes, lambda: probe.last_name() == 'black')
    assert spin_until(
        nodes,
        lambda: probe.led_switch.publish(Bool(data=True)) or probe.last_name() == 'blue',
    )
    assert probe.last_color() == (0.0, 0.0, 1.0, 1.0)


def test_color_sensor_goes_back_to_the_object_when_the_light_stops(ros):
    sensor = ros.add(ColorSensorNode('eye', parameter_overrides=[
        Parameter('topic', value='/leds/desk/light'),
    ]))
    led = ros.add(VirtualLedNode('desk'))
    probe = ros.add(ColorProbe())
    assert spin_until([sensor, led, probe], lambda: probe.last_name() == 'black')

    ros.destroy(led)

    assert spin_until([sensor, probe], lambda: probe.last_name() == 'white')


def test_color_sensor_output_can_be_remapped(ros):
    sensor = ros.add(ColorSensorNode('eye'))
    probe = ros.add(ColorProbe(color='/my_color'))

    assert sensor.set_parameters([Parameter('output_topic', value='/my_color')])[0].successful

    assert spin_until([sensor, probe], lambda: probe.last_color() == (1.0, 1.0, 1.0, 1.0))
    assert sensor.count_publishers('/color_sensors/eye/color') == 0
