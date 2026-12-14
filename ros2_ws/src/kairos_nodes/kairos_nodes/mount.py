"""Puts a sensor on a diff drive base, so that it measures from where the base really is."""
import math

from geometry_msgs.msg import TransformStamped
from rcl_interfaces.msg import ParameterDescriptor, SetParametersResult
from rclpy.node import Node
from tf2_msgs.msg import TFMessage

from kairos_nodes.devices import is_device_name
from kairos_nodes.topics import on_topic_changed
from kairos_nodes.world import World

MOUNT_PARAMETER = 'mount'


class Mount:
    """The `mount` parameter of a sensor node: the base it is on, or '' for none.

    The base is looked up each time, as it can come and go. The sensor has a publisher on /tf
    only while it is on a base, so one that is not looks as it always did in the ROS graph.
    """

    def __init__(self, node: Node, world: World, frame_id: str):
        self._node = node
        self._frame_id = frame_id
        self._frames = None
        self._missing = False
        self.world = world if world is not None else World()
        node.declare_parameter(
            MOUNT_PARAMETER,
            '',
            ParameterDescriptor(description='Name of the diff drive it is on; empty for none'),
        )
        node.add_on_set_parameters_callback(self._reject_bad_name)
        node.add_post_set_parameters_callback(
            lambda params: on_topic_changed(params, self._move, MOUNT_PARAMETER)
        )
        self._move(self.base)

    @property
    def base(self) -> str:
        return self._node.get_parameter(MOUNT_PARAMETER).value

    @staticmethod
    def _reject_bad_name(params) -> SetParametersResult:
        for param in params:
            if param.name == MOUNT_PARAMETER and param.value and not is_device_name(param.value):
                return SetParametersResult(
                    successful=False, reason=f'mount: {param.value!r} is not the name of a device'
                )
        return SetParametersResult(successful=True)

    def _move(self, base: str):
        self._missing = False
        if base and self._frames is None:
            self._frames = self._node.create_publisher(TFMessage, '/tf', 100)
        elif not base and self._frames is not None:
            self._node.destroy_publisher(self._frames)
            self._frames = None

    def pose(self):
        """Return where the base really is (x, y, yaw), or None while there is no such base."""
        pose = self.world.body(self.base)
        if pose is None and not self._missing:
            self._node.get_logger().warning(
                f'no diff drive named "{self.base}" to be on: sending nothing until there is one'
            )
        self._missing = pose is None
        return pose

    def send_frame(self, stamp, x: float = 0.0, y: float = 0.0, yaw: float = 0.0):
        """Tell on /tf where on the base the sensor is."""
        frame = TransformStamped()
        frame.header.stamp = stamp
        frame.header.frame_id = f'{self.base}_base_link'
        frame.child_frame_id = self._frame_id
        frame.transform.translation.x = x
        frame.transform.translation.y = y
        frame.transform.rotation.z = math.sin(yaw / 2.0)
        frame.transform.rotation.w = math.cos(yaw / 2.0)
        self._frames.publish(TFMessage(transforms=[frame]))
