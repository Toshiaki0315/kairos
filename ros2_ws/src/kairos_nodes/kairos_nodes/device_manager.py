"""/device_manager: starts and stops devices and the safety controller at runtime."""
from collections.abc import Callable

from rcl_interfaces.msg import ParameterDescriptor
import rclpy
from rclpy.executors import SingleThreadedExecutor
from rclpy.node import Node
from rclpy.parameter import Parameter

from kairos_interfaces.srv import AddDevice, ListDevices, RemoveDevice
from kairos_nodes.bldc_motor import VirtualBldcMotorNode
from kairos_nodes.buzzer import VirtualBuzzerNode
from kairos_nodes.color_sensor import ColorSensorNode
from kairos_nodes.converter import ThresholdConverterNode
from kairos_nodes.devices import check_add, check_remove, CONTROLLER_NAME
from kairos_nodes.diff_drive import VirtualDiffDriveNode
from kairos_nodes.distance_sensor import DistanceSensorNode
from kairos_nodes.gps import VirtualGpsNode
from kairos_nodes.imu import VirtualImuNode
from kairos_nodes.led import VirtualLedNode
from kairos_nodes.lidar import VirtualLidarNode
from kairos_nodes.light_sensor import VirtualLightSensorNode
from kairos_nodes.linear_actuator import VirtualLinearActuatorNode
from kairos_nodes.safety_controller import SafetyControllerNode
from kairos_nodes.servo import VirtualServoNode
from kairos_nodes.stepper import VirtualStepperNode
from kairos_nodes.switch import VirtualSwitchNode
from kairos_nodes.thermometer import VirtualThermometerNode
from kairos_nodes.ultrasonic import VirtualUltrasonicNode
from kairos_nodes.virtual_motor import VirtualMotorNode
from kairos_nodes.world import World
from kairos_nodes.world_node import WorldNode

DEVICE_FACTORIES = {
    'sensor': DistanceSensorNode,
    'motor': VirtualMotorNode,
    'switch': VirtualSwitchNode,
    'led': VirtualLedNode,
    'thermometer': VirtualThermometerNode,
    'light_sensor': VirtualLightSensorNode,
    'converter': ThresholdConverterNode,
    'servo': VirtualServoNode,
    'buzzer': VirtualBuzzerNode,
    'ultrasonic': VirtualUltrasonicNode,
    'color_sensor': ColorSensorNode,
    'imu': VirtualImuNode,
    'lidar': VirtualLidarNode,
    'gps': VirtualGpsNode,
    'stepper': VirtualStepperNode,
    'bldc_motor': VirtualBldcMotorNode,
    'linear_actuator': VirtualLinearActuatorNode,
    'diff_drive': VirtualDiffDriveNode,
    # The controller has a fixed name, checked by check_add.
    'controller': lambda _name, **kwargs: SafetyControllerNode(**kwargs),
    'world': WorldNode,
}
# The devices that share the world: what stands in it, moves in it and measures it.
IN_THE_WORLD = ('world', 'diff_drive', 'ultrasonic', 'lidar')

# Jazzy's rclpy never takes a node's ~/get_type_description service off the graph when the node
# is destroyed. Each removed device left one behind, and re-creating a device under the same
# name (as the GUI's tests do hundreds of times) piled them up until a new process took seconds
# to get the first message from that device. The devices do not need the service.
DEVICE_PARAMETERS = [Parameter('start_type_description_service', value=False)]


class DeviceManagerNode(Node):
    """Hosts the device and controller nodes in its own process; adds and removes them.

    Hosting /safety_controller here lets learners kill it from the GUI and watch
    what the motors do without it.

    rclpy has no component container, so the manager plays that role: every device
    is a regular Node handed to the same executor through `add_node`, and taken off
    it through `remove_node` before it is destroyed.

    Services:
      ~/add_device (kairos_interfaces/srv/AddDevice)
      ~/remove_device (kairos_interfaces/srv/RemoveDevice)
      ~/list_devices (kairos_interfaces/srv/ListDevices)

    Parameters (read once at startup):
      initial_sensors (string[]): sensors to start with.
      initial_motors (string[]): motors to start with.
      start_safety_controller (bool): start /safety_controller as well.
    """

    def __init__(
        self,
        add_node: Callable[[Node], object],
        remove_node: Callable[[Node], object],
        **kwargs,
    ):
        super().__init__('device_manager', **kwargs)
        self._add_node = add_node
        self._remove_node = remove_node
        self._devices = {kind: {} for kind in DEVICE_FACTORIES}
        self._world = World()

        self.declare_parameter(
            'initial_sensors', ['front'], ParameterDescriptor(description='Sensors at startup')
        )
        self.declare_parameter(
            'initial_motors', ['main'], ParameterDescriptor(description='Motors at startup')
        )
        self.declare_parameter(
            'start_safety_controller',
            True,
            ParameterDescriptor(description='Start /safety_controller'),
        )
        initial = [('sensor', name) for name in self.get_parameter('initial_sensors').value]
        initial += [('motor', name) for name in self.get_parameter('initial_motors').value]
        if self.get_parameter('start_safety_controller').value:
            initial.append(('controller', CONTROLLER_NAME))
        for kind, name in initial:
            error = self.add_device(kind, name)
            if error:
                self.get_logger().error(f'skipping initial {kind}: {error}')

        self.create_service(AddDevice, '~/add_device', self._on_add)
        self.create_service(RemoveDevice, '~/remove_device', self._on_remove)
        self.create_service(ListDevices, '~/list_devices', self._on_list)

    def add_device(self, kind: str, name: str):
        """Start a device; return an error message, or None on success."""
        error = check_add(kind, name, self._devices.get(kind, {}))
        if error:
            return error
        shared = {'world': self._world} if kind in IN_THE_WORLD else {}
        try:
            node = DEVICE_FACTORIES[kind](name, parameter_overrides=DEVICE_PARAMETERS, **shared)
        except Exception as error:  # e.g. its topic already carries another type of message
            return f'could not start {kind} "{name}": {error}'
        self._devices[kind][name] = node
        self._add_node(node)
        self.get_logger().info(f'{kind} added: {node.get_fully_qualified_name()}')
        return None

    def remove_device(self, kind: str, name: str):
        """Stop a device; return an error message, or None on success."""
        error = check_remove(kind, name, self._devices.get(kind, {}))
        if error:
            return error
        node = self._devices[kind].pop(name)
        full_name = node.get_fully_qualified_name()
        self._remove_node(node)
        node.destroy_node()
        self.get_logger().info(f'{kind} removed: {full_name}')
        return None

    def _on_add(self, request, response):
        error = self.add_device(request.kind, request.name)
        response.success = error is None
        response.message = error or f'{request.kind} "{request.name}" added'
        return response

    def _on_remove(self, request, response):
        error = self.remove_device(request.kind, request.name)
        response.success = error is None
        response.message = error or f'{request.kind} "{request.name}" removed'
        return response

    def _on_list(self, _request, response):
        response.sensors = sorted(self._devices['sensor'])
        response.motors = sorted(self._devices['motor'])
        response.switches = sorted(self._devices['switch'])
        response.leds = sorted(self._devices['led'])
        response.thermometers = sorted(self._devices['thermometer'])
        response.light_sensors = sorted(self._devices['light_sensor'])
        response.converters = sorted(self._devices['converter'])
        response.servos = sorted(self._devices['servo'])
        response.buzzers = sorted(self._devices['buzzer'])
        response.ultrasonics = sorted(self._devices['ultrasonic'])
        response.color_sensors = sorted(self._devices['color_sensor'])
        response.imus = sorted(self._devices['imu'])
        response.lidars = sorted(self._devices['lidar'])
        response.gps = sorted(self._devices['gps'])
        response.steppers = sorted(self._devices['stepper'])
        response.bldc_motors = sorted(self._devices['bldc_motor'])
        response.linear_actuators = sorted(self._devices['linear_actuator'])
        response.diff_drives = sorted(self._devices['diff_drive'])
        response.controllers = sorted(self._devices['controller'])
        response.worlds = sorted(self._devices['world'])
        return response

    def destroy_node(self):
        for kind, devices in self._devices.items():
            for name in list(devices):
                self.remove_device(kind, name)
        return super().destroy_node()


def main(args=None):
    rclpy.init(args=args)
    executor = SingleThreadedExecutor()
    manager = DeviceManagerNode(add_node=executor.add_node, remove_node=executor.remove_node)
    executor.add_node(manager)
    try:
        executor.spin()
    except KeyboardInterrupt:
        pass
    finally:
        manager.destroy_node()
        executor.shutdown()
        rclpy.try_shutdown()
