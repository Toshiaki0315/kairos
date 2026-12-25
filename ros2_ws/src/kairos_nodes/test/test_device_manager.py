import gc
import time

import pytest
from rclpy.executors import SingleThreadedExecutor
from rclpy.node import Node
from rclpy.parameter import Parameter
from std_msgs.msg import Bool, Float32

from kairos_interfaces.srv import AddDevice, ListDevices, RemoveDevice
from kairos_nodes.device_manager import DEVICE_FACTORIES, DeviceManagerNode
from kairos_nodes.devices import FIXED_NAMES


class Harness:
    """Runs a DeviceManagerNode the way main() does: devices are hosted on the same executor."""

    def __init__(self, ros, sensors=('front',), motors=('main',), controller=False):
        self.executor = SingleThreadedExecutor()
        self.manager = ros.add(
            DeviceManagerNode(
                add_node=self.executor.add_node,
                remove_node=self.executor.remove_node,
                parameter_overrides=[
                    Parameter('initial_sensors', value=list(sensors)),
                    Parameter('initial_motors', value=list(motors)),
                    Parameter('start_safety_controller', value=controller),
                ],
            )
        )
        self.client = ros.add(Node('test_client'))
        self.executor.add_node(self.manager)
        self.executor.add_node(self.client)
        self.add = self.client.create_client(AddDevice, '/device_manager/add_device')
        self.remove = self.client.create_client(RemoveDevice, '/device_manager/remove_device')
        self.list = self.client.create_client(ListDevices, '/device_manager/list_devices')

    def spin_until(self, condition, timeout=5.0):
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            if condition():
                return True
            self.executor.spin_once(timeout_sec=0.05)
        return condition()

    def call(self, client, request):
        assert self.spin_until(lambda: client.service_is_ready()), 'service not available'
        future = client.call_async(request)
        assert self.spin_until(future.done)
        return future.result()

    def add_device(self, kind, name):
        return self.call(self.add, AddDevice.Request(kind=kind, name=name))

    def remove_device(self, kind, name):
        return self.call(self.remove, RemoveDevice.Request(kind=kind, name=name))

    def devices(self):
        response = self.call(self.list, ListDevices.Request())
        return list(response.sensors), list(response.motors)

    def controllers(self):
        return list(self.call(self.list, ListDevices.Request()).controllers)

    def hosted(self, name):
        return next(n for n in self.executor.get_nodes() if n.get_fully_qualified_name() == name)

    def hosted_names(self):
        return sorted(
            n.get_fully_qualified_name()
            for n in self.executor.get_nodes()
            if n not in (self.manager, self.client)
        )

    def shutdown(self):
        self.executor.shutdown()


@pytest.fixture
def harness(ros):
    h = Harness(ros, sensors=('front',), motors=('left', 'right'))
    yield h
    h.shutdown()


def test_starts_initial_devices_from_parameters(harness):
    assert harness.devices() == (['front'], ['left', 'right'])
    assert harness.hosted_names() == ['/motors/left', '/motors/right', '/sensors/front']


def test_added_sensor_runs_and_publishes(harness):
    response = harness.add_device('sensor', 'rear')

    assert response.success, response.message
    assert harness.devices() == (['front', 'rear'], ['left', 'right'])
    readings = []
    harness.client.create_subscription(
        Float32, '/sensors/rear/distance', lambda m: readings.append(m.data), 10
    )
    assert harness.spin_until(lambda: len(readings) >= 2)


def test_added_motor_is_listed_and_hosted(harness):
    assert harness.add_device('motor', 'center').success
    assert harness.devices() == (['front'], ['center', 'left', 'right'])
    assert '/motors/center' in harness.hosted_names()


def test_switches_and_leds_are_added_listed_hosted_and_removed(harness):
    assert harness.add_device('switch', 'door').success
    assert harness.add_device('led', 'desk').success

    response = harness.call(harness.list, ListDevices.Request())
    assert list(response.switches) == ['door']
    assert list(response.leds) == ['desk']
    assert {'/switches/door', '/leds/desk'} <= set(harness.hosted_names())

    assert harness.remove_device('switch', 'door').success
    assert harness.remove_device('led', 'desk').success
    response = harness.call(harness.list, ListDevices.Request())
    assert list(response.switches) == [] and list(response.leds) == []


def test_thermometers_and_converters_are_added_listed_hosted_and_removed(harness):
    assert harness.add_device('thermometer', 'room').success
    assert harness.add_device('converter', 'hot').success

    response = harness.call(harness.list, ListDevices.Request())
    assert list(response.thermometers) == ['room']
    assert list(response.converters) == ['hot']
    assert {'/thermometers/room', '/converters/hot'} <= set(harness.hosted_names())

    assert harness.remove_device('thermometer', 'room').success
    assert harness.remove_device('converter', 'hot').success
    response = harness.call(harness.list, ListDevices.Request())
    assert list(response.thermometers) == [] and list(response.converters) == []


def test_light_sensors_are_added_listed_hosted_and_removed(harness):
    assert harness.add_device('light_sensor', 'window').success

    response = harness.call(harness.list, ListDevices.Request())
    assert list(response.light_sensors) == ['window']
    assert '/light_sensors/window' in harness.hosted_names()

    assert harness.remove_device('light_sensor', 'window').success
    response = harness.call(harness.list, ListDevices.Request())
    assert list(response.light_sensors) == []


def test_ultrasonics_are_added_listed_hosted_and_removed(harness):
    assert harness.add_device('ultrasonic', 'front').success

    response = harness.call(harness.list, ListDevices.Request())
    assert list(response.ultrasonics) == ['front']
    assert '/ultrasonics/front' in harness.hosted_names()

    assert harness.remove_device('ultrasonic', 'front').success
    response = harness.call(harness.list, ListDevices.Request())
    assert list(response.ultrasonics) == []


def test_color_sensors_are_added_listed_hosted_and_removed(harness):
    assert harness.add_device('color_sensor', 'eye').success

    response = harness.call(harness.list, ListDevices.Request())
    assert list(response.color_sensors) == ['eye']
    assert '/color_sensors/eye' in harness.hosted_names()

    assert harness.remove_device('color_sensor', 'eye').success
    response = harness.call(harness.list, ListDevices.Request())
    assert list(response.color_sensors) == []


def test_imus_are_added_listed_hosted_and_removed(harness):
    assert harness.add_device('imu', 'body').success

    response = harness.call(harness.list, ListDevices.Request())
    assert list(response.imus) == ['body']
    assert '/imus/body' in harness.hosted_names()

    assert harness.remove_device('imu', 'body').success
    response = harness.call(harness.list, ListDevices.Request())
    assert list(response.imus) == []


def test_lidars_are_added_listed_hosted_and_removed(harness):
    assert harness.add_device('lidar', 'top').success

    response = harness.call(harness.list, ListDevices.Request())
    assert list(response.lidars) == ['top']
    assert '/lidars/top' in harness.hosted_names()

    assert harness.remove_device('lidar', 'top').success
    response = harness.call(harness.list, ListDevices.Request())
    assert list(response.lidars) == []


def test_gps_receivers_are_added_listed_hosted_and_removed(harness):
    assert harness.add_device('gps', 'roof').success

    response = harness.call(harness.list, ListDevices.Request())
    assert list(response.gps) == ['roof']
    assert '/gps/roof' in harness.hosted_names()

    assert harness.remove_device('gps', 'roof').success
    response = harness.call(harness.list, ListDevices.Request())
    assert list(response.gps) == []


def test_diff_drives_are_added_listed_hosted_and_removed(harness):
    assert harness.add_device('diff_drive', 'rover').success

    response = harness.call(harness.list, ListDevices.Request())
    assert list(response.diff_drives) == ['rover']
    assert '/diff_drives/rover' in harness.hosted_names()

    assert harness.remove_device('diff_drive', 'rover').success
    response = harness.call(harness.list, ListDevices.Request())
    assert list(response.diff_drives) == []


def test_linear_actuators_are_added_listed_hosted_and_removed(harness):
    assert harness.add_device('linear_actuator', 'lift').success

    response = harness.call(harness.list, ListDevices.Request())
    assert list(response.linear_actuators) == ['lift']
    assert '/linear_actuators/lift' in harness.hosted_names()

    assert harness.remove_device('linear_actuator', 'lift').success
    response = harness.call(harness.list, ListDevices.Request())
    assert list(response.linear_actuators) == []


def test_bldc_motors_are_added_listed_hosted_and_removed(harness):
    assert harness.add_device('bldc_motor', 'wheel').success

    response = harness.call(harness.list, ListDevices.Request())
    assert list(response.bldc_motors) == ['wheel']
    assert '/bldc_motors/wheel' in harness.hosted_names()

    assert harness.remove_device('bldc_motor', 'wheel').success
    response = harness.call(harness.list, ListDevices.Request())
    assert list(response.bldc_motors) == []


def test_steppers_are_added_listed_hosted_and_removed(harness):
    assert harness.add_device('stepper', 'table').success

    response = harness.call(harness.list, ListDevices.Request())
    assert list(response.steppers) == ['table']
    assert '/steppers/table' in harness.hosted_names()

    assert harness.remove_device('stepper', 'table').success
    response = harness.call(harness.list, ListDevices.Request())
    assert list(response.steppers) == []


def test_servos_and_buzzers_are_added_listed_hosted_and_removed(harness):
    assert harness.add_device('servo', 'arm').success
    assert harness.add_device('buzzer', 'alarm').success

    response = harness.call(harness.list, ListDevices.Request())
    assert list(response.servos) == ['arm']
    assert list(response.buzzers) == ['alarm']
    assert {'/servos/arm', '/buzzers/alarm'} <= set(harness.hosted_names())

    assert harness.remove_device('servo', 'arm').success
    assert harness.remove_device('buzzer', 'alarm').success
    response = harness.call(harness.list, ListDevices.Request())
    assert list(response.servos) == [] and list(response.buzzers) == []


def test_the_world_is_there_only_while_it_is_added(harness):
    def worlds():
        return list(harness.call(harness.list, ListDevices.Request()).worlds)

    assert worlds() == []
    assert harness.add_device('world', 'world').success
    assert worlds() == ['world']
    assert '/world' in harness.hosted_names()

    assert harness.remove_device('world', 'world').success
    assert worlds() == []
    assert '/world' not in harness.hosted_names()


def test_a_hosted_base_drives_in_the_world_that_is_added(harness):
    gaps = []
    harness.client.create_subscription(
        Float32, '/world/rover/clearance', lambda m: gaps.append(m.data), 10
    )
    assert harness.add_device('diff_drive', 'rover').success
    assert harness.add_device('world', 'world').success

    # From the middle of the room, the pillar (1.5 m ahead, 0.25 m in radius) is nearest.
    assert harness.spin_until(lambda: len(gaps) > 0)
    assert abs(gaps[-1] - (1.5 - 0.25 - 0.18)) < 1e-6


def test_a_base_that_could_not_start_does_not_stand_in_the_world(harness):
    bases = []
    harness.client.create_subscription(
        Float32, '/world/ghost/clearance', lambda m: bases.append('ghost'), 10
    )
    harness.client.create_subscription(
        Float32, '/world/rover/clearance', lambda m: bases.append('rover'), 10
    )
    assert harness.add_device('world', 'world').success
    in_the_way = harness.client.create_publisher(Float32, '/diff_drives/ghost/cmd_vel', 10)

    response = harness.add_device('diff_drive', 'ghost')
    assert not response.success
    assert 'could not start diff_drive "ghost"' in response.message
    assert harness.add_device('diff_drive', 'rover').success
    assert harness.spin_until(lambda: bases.count('rover') >= 3)
    assert 'ghost' not in bases

    # The name is free again.
    harness.client.destroy_publisher(in_the_way)
    assert harness.add_device('diff_drive', 'ghost').success
    assert harness.spin_until(lambda: 'ghost' in bases)


@pytest.mark.parametrize('kind, node, topic', [
    ('diff_drive', '/diff_drives/ghost', 'cmd_vel'),
    ('ultrasonic', '/ultrasonics/ghost', 'range'),
    ('servo', '/servos/ghost', 'position'),
    ('sensor', '/sensors/ghost', 'distance'),
])
def test_nothing_is_left_of_a_device_that_could_not_start(harness, kind, node, topic):
    def is_in_the_graph():
        names = harness.client.get_node_names_and_namespaces()
        return node in [f'{namespace}/{name}' for name, namespace in names]

    in_the_way = harness.client.create_publisher(Bool, f'{node}/{topic}', 10)
    # Python would clean up some time later by itself, and hide that nobody else does.
    gc.disable()
    try:
        assert not harness.add_device(kind, 'ghost').success
        assert harness.spin_until(lambda: not is_in_the_graph())
    finally:
        gc.enable()

    harness.client.destroy_publisher(in_the_way)
    assert harness.add_device(kind, 'ghost').success
    assert harness.spin_until(is_in_the_graph)


def test_removed_device_stops(harness):
    response = harness.remove_device('sensor', 'front')

    assert response.success, response.message
    assert harness.devices() == ([], ['left', 'right'])
    assert '/sensors/front' not in harness.hosted_names()
    # The executor keeps spinning without touching the destroyed node.
    assert harness.add_device('sensor', 'front').success
    assert harness.devices() == (['front'], ['left', 'right'])


@pytest.mark.parametrize('kind', sorted(DEVICE_FACTORIES))
def test_removed_device_leaves_no_service_behind(harness, kind):
    # Jazzy's rclpy never takes a node's ~/get_type_description service off the graph, so each
    # removed device used to leave one behind. Re-creating a device under the same name piled
    # them up, and a new process then took seconds to get the first message from that device.
    name = FIXED_NAMES.get(kind, 'gone')
    assert harness.add_device(kind, name).success
    node_name = next(n for n in harness.hosted_names() if n.endswith(f'/{name}'))

    def services():
        return [s for s, _ in harness.client.get_service_names_and_types()
                if s.startswith(f'{node_name}/')]

    assert harness.spin_until(lambda: services() != []), 'the device never appeared'
    assert harness.remove_device(kind, name).success
    assert harness.spin_until(lambda: services() == []), services()


@pytest.mark.parametrize(
    ('kind', 'name', 'reason'),
    [('sensor', 'front', 'already'), ('sensor', 'Bad-Name', 'name'), ('camera', 'cam', 'kind')],
)
def test_rejected_add_reports_why(harness, kind, name, reason):
    response = harness.add_device(kind, name)

    assert not response.success
    assert reason in response.message
    assert harness.devices() == (['front'], ['left', 'right'])


def test_rejected_remove_reports_why(harness):
    response = harness.remove_device('motor', 'nothing')

    assert not response.success
    assert 'no motor' in response.message


def test_starts_the_safety_controller_by_default(ros):
    manager = DeviceManagerNode(add_node=lambda n: None, remove_node=lambda n: None)
    try:
        assert manager.get_parameter('start_safety_controller').value is True
    finally:
        manager.destroy_node()


@pytest.fixture
def with_controller(ros):
    h = Harness(ros, sensors=('front',), motors=('main',), controller=True)
    yield h
    h.shutdown()


def test_hosted_safety_controller_drives_hosted_motors(with_controller):
    assert with_controller.controllers() == ['safety_controller']
    assert '/safety_controller' in with_controller.hosted_names()
    motor = with_controller.hosted('/motors/main')
    assert with_controller.spin_until(lambda: motor.linear_x == 0.5)


def test_safety_controller_can_be_killed_and_restarted(with_controller):
    motor = with_controller.hosted('/motors/main')
    assert with_controller.spin_until(lambda: motor.linear_x == 0.5)

    response = with_controller.remove_device('controller', 'safety_controller')

    assert response.success, response.message
    assert with_controller.controllers() == []
    assert '/safety_controller' not in with_controller.hosted_names()
    assert with_controller.devices() == (['front'], ['main'])

    assert with_controller.add_device('controller', 'safety_controller').success
    assert with_controller.controllers() == ['safety_controller']
    assert not with_controller.add_device('controller', 'safety_controller').success


@pytest.mark.parametrize('threshold, touches', [(20.0, True), (60.0, False)])
def test_a_late_sensor_and_soft_brakes_need_a_longer_stop_distance(ros, threshold, touches):
    h = Harness(ros, sensors=('other',), motors=('main',), controller=True)
    gaps = []
    h.client.create_subscription(
        Float32, '/world/rover/clearance', lambda m: gaps.append(m.data), 10
    )
    try:
        assert h.remove_device('sensor', 'other').success
        controller = h.hosted('/safety_controller')
        assert controller.set_parameters([Parameter('threshold', value=threshold)])[0].successful
        assert h.add_device('world', 'world').success
        assert h.add_device('diff_drive', 'rover').success
        base = h.hosted('/diff_drives/rover')
        assert base.set_parameters([Parameter('max_acceleration', value=0.5)])[0].successful
        assert h.add_device('ultrasonic', 'front').success
        assert all(result.successful for result in h.hosted('/ultrasonics/front').set_parameters([
            Parameter('mount', value='rover'), Parameter('delay', value=0.2),
        ]))

        # 0.5 m/s: up to 0.4 s late (0.2 s of delay and two 10 Hz steps) is 0.20 m, and braking
        # at 0.5 m/s² takes 0.25 m more. So 20 cm is too short, and 60 cm is enough.
        h.spin_until(lambda: gaps and gaps[-1] == 0.0, timeout=6.0)
        assert (min(gaps) == 0.0) == touches, min(gaps)
        assert min(gaps) < 0.6, 'it never came near the pillar'
    finally:
        h.shutdown()


@pytest.mark.parametrize('reading, touches', [('none', False), ('clear', True)])
def test_a_base_stops_when_its_sensor_goes_silent_but_not_when_it_reads_nothing_there(
    ros, reading, touches
):
    h = Harness(ros, sensors=('other',), motors=('main',), controller=True)
    gaps = []
    h.client.create_subscription(
        Float32, '/world/rover/clearance', lambda m: gaps.append(m.data), 10
    )
    try:
        assert h.remove_device('sensor', 'other').success
        controller = h.hosted('/safety_controller')
        assert controller.set_parameters([Parameter('sensor_timeout', value=0.3)])[0].successful
        assert h.add_device('world', 'world').success
        assert h.add_device('diff_drive', 'rover').success
        assert h.add_device('ultrasonic', 'front').success
        sensor = h.hosted('/ultrasonics/front')
        assert sensor.set_parameters([Parameter('mount', value='rover')])[0].successful
        assert h.spin_until(lambda: gaps and gaps[-1] < 0.95, timeout=10.0)

        assert all(result.successful for result in sensor.set_parameters([
            Parameter('dropout', value=1.0), Parameter('dropout_reading', value=reading),
        ]))

        # Silent for 0.3 s, it is not trusted any more: 0.5 m/s takes the base 0.25 m at most
        # until then. "Nothing there" is as good a reading as any, so the base goes on.
        h.spin_until(lambda: gaps[-1] == 0.0, timeout=5.0)
        assert (min(gaps) == 0.0) == touches, min(gaps)
        assert touches or min(gaps) > 0.6
    finally:
        h.shutdown()


@pytest.mark.parametrize('stops, touches', [(False, True), (True, False)])
def test_a_base_whose_front_sensor_goes_silent_stops_though_the_rear_one_goes_on_if_asked_to(
    ros, stops, touches
):
    h = Harness(ros, sensors=('other',), motors=('main',), controller=True)
    gaps = []
    h.client.create_subscription(
        Float32, '/world/rover/clearance', lambda m: gaps.append(m.data), 10
    )
    try:
        assert h.remove_device('sensor', 'other').success
        controller = h.hosted('/safety_controller')
        assert all(result.successful for result in controller.set_parameters([
            Parameter('sensor_timeout', value=0.3), Parameter('stop_on_silence', value=stops),
        ]))
        assert h.add_device('world', 'world').success
        assert h.add_device('diff_drive', 'rover').success
        for name, angle in (('rear', 180.0), ('front', 0.0)):
            assert h.add_device('ultrasonic', name).success
            assert all(
                result.successful for result in h.hosted(f'/ultrasonics/{name}').set_parameters([
                    Parameter('mount', value='rover'), Parameter('mount_angle', value=angle),
                ])
            )
        assert h.spin_until(lambda: gaps and gaps[-1] < 0.95, timeout=10.0)

        front = h.hosted('/ultrasonics/front')
        assert front.set_parameters([Parameter('dropout', value=1.0)])[0].successful

        h.spin_until(lambda: gaps[-1] == 0.0, timeout=5.0)
        assert (min(gaps) == 0.0) == touches, min(gaps)
        assert touches or min(gaps) > 0.6
    finally:
        h.shutdown()


def test_the_safety_controller_stops_a_base_by_what_the_sensor_on_it_sees(ros):
    h = Harness(ros, sensors=('other',), motors=('main',), controller=True)
    gaps = []
    h.client.create_subscription(
        Float32, '/world/rover/clearance', lambda m: gaps.append(m.data), 10
    )
    try:
        assert h.remove_device('sensor', 'other').success
        assert h.add_device('world', 'world').success
        assert h.add_device('diff_drive', 'rover').success
        assert h.add_device('ultrasonic', 'front').success
        sensor = h.hosted('/ultrasonics/front')
        assert sensor.set_parameters([Parameter('mount', value='rover')])[0].successful

        # Nobody moves a slider: the base drives up to the pillar 1.07 m ahead, and the
        # controller sees it come within 20 cm.
        assert h.spin_until(lambda: gaps and gaps[-1] < 0.2, timeout=10.0)
        h.spin_until(lambda: False, timeout=1.0)
        stopped = gaps[-1]
        h.spin_until(lambda: False, timeout=0.5)
        assert gaps[-1] == stopped, 'it is still moving'
        assert min(gaps) > 0.0, 'it touched the pillar'
    finally:
        h.shutdown()
