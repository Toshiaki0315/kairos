"""Virtual linear actuator: a rod that slides to the position it is sent (a prismatic joint)."""
import math

from geometry_msgs.msg import TransformStamped
from rcl_interfaces.msg import FloatingPointRange, ParameterDescriptor
from rclpy.node import Node
from sensor_msgs.msg import JointState
from std_msgs.msg import Float64
from tf2_ros import TransformBroadcaster

from kairos_nodes.servo import BASE_FRAME
from kairos_nodes.spin import spin_node
from kairos_nodes.steady import create_steady_timer
from kairos_nodes.stopwatch import Stopwatch
from kairos_nodes.topics import RewirableSubscription, TOPIC_PARAMETER

__all__ = ['BASE_FRAME', 'STROKE_M', 'VirtualLinearActuatorNode']

LINEAR_ACTUATOR_NAMESPACE = '/linear_actuators'
DEFAULT_LINEAR_ACTUATOR_NAME = 'lift'
DEFAULT_TOPIC = '~/command'
# Where it says where the rod is. It does not move on a remap.
JOINT_STATES_TOPIC = '~/joint_states'
PUBLISH_RATE_HZ = 10.0
# How far the rod can come out, in metres.
STROKE_M = 0.1
DEFAULT_SPEED = 0.02
MAX_SPEED = 0.1


class VirtualLinearActuatorNode(Node):
    """Node /linear_actuators/<name>: slides its rod to the position sent on ~/command.

    The command (std_msgs/Float64, metres out from fully retracted) is held to the 0 to 0.1 m
    stroke; NaN and inf are ignored. The rod moves there at `speed` m/s. At 10 Hz it sends on
    /linear_actuators/<name>/joint_states (sensor_msgs/JointState) the position (m) and velocity
    (m/s) of the prismatic joint <name>_joint, and on /tf the frames `<name>_body` (on `base`)
    and `<name>_rod`, which slides along the body's x axis. Setting `topic` moves the input.
    """

    def __init__(self, name: str = DEFAULT_LINEAR_ACTUATOR_NAME, **kwargs):
        super().__init__(name, namespace=LINEAR_ACTUATOR_NAMESPACE, **kwargs)
        self._joint = f'{name}_joint'
        self.declare_parameter(
            'speed',
            DEFAULT_SPEED,
            ParameterDescriptor(
                description='How fast the rod moves, in m/s',
                floating_point_range=[
                    FloatingPointRange(from_value=0.001, to_value=MAX_SPEED, step=0.0)
                ],
            ),
        )
        self.declare_parameter(
            TOPIC_PARAMETER, DEFAULT_TOPIC, ParameterDescriptor(description='Input topic')
        )
        self._target = 0.0
        self._position = 0.0
        self._stopwatch = Stopwatch(self, 1.0 / PUBLISH_RATE_HZ)
        self._input = RewirableSubscription(self, Float64, self._on_command)
        self._joint_states = self.create_publisher(JointState, JOINT_STATES_TOPIC, 10)
        self._tf_broadcaster = TransformBroadcaster(self)
        create_steady_timer(self, 1.0 / PUBLISH_RATE_HZ, self._step)

    def _on_command(self, msg: Float64):
        if not math.isfinite(msg.data):
            return
        self._target = max(0.0, min(STROKE_M, msg.data))

    def _step(self):
        now, dt = self._stopwatch.lap()

        speed = float(self.get_parameter('speed').value)
        remaining = self._target - self._position
        move = max(-speed * dt, min(speed * dt, remaining))
        self._position += move
        velocity = 0.0
        if move != 0.0:
            velocity = math.copysign(speed, move)

        stamp = now.to_msg()
        state = JointState()
        state.header.stamp = stamp
        state.name = [self._joint]
        state.position = [self._position]
        state.velocity = [velocity]
        self._joint_states.publish(state)
        self._tf_broadcaster.sendTransform(self._frames(stamp))

    def _frames(self, stamp):
        name = self.get_name()
        body = TransformStamped()
        body.header.stamp = stamp
        body.header.frame_id = BASE_FRAME
        body.child_frame_id = f'{name}_body'
        body.transform.rotation.w = 1.0
        rod = TransformStamped()
        rod.header.stamp = stamp
        rod.header.frame_id = body.child_frame_id
        rod.child_frame_id = f'{name}_rod'
        # A prismatic joint: the rod slides along the body's x axis and does not turn.
        rod.transform.translation.x = self._position
        rod.transform.rotation.w = 1.0
        return [body, rod]


def main(args=None):
    spin_node(VirtualLinearActuatorNode, args)
