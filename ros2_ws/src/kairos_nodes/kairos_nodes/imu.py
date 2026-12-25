"""Virtual IMU: publishes sensor_msgs/Imu, the orientation, turn rate and acceleration it feels."""
import math

from rcl_interfaces.msg import FloatingPointRange, ParameterDescriptor
from rclpy.node import Node
from sensor_msgs.msg import Imu

from kairos_nodes.spin import spin_node
from kairos_nodes.steady import create_steady_timer
from kairos_nodes.stopwatch import Stopwatch
from kairos_nodes.topics import RewirablePublisher, TOPIC_PARAMETER

IMU_NAMESPACE = '/imus'
DEFAULT_IMU_NAME = 'body'
DEFAULT_TOPIC = '~/data'
PUBLISH_RATE_HZ = 10.0
# How fast it turns towards a new attitude, so that the turn shows up in angular_velocity.
TURN_RATE_DEG_S = 90.0
GRAVITY = 9.80665
# Target attitude in degrees: (name, lowest, highest).
ANGLES = (('roll', -180.0, 180.0), ('pitch', -90.0, 90.0), ('yaw', -180.0, 180.0))
# How sure it is, as the variance of each axis; the axes' errors are independent (diagonal).
ORIENTATION_VARIANCE = math.radians(2.0) ** 2  # rad², a 2° error
ANGULAR_VELOCITY_VARIANCE = 0.02 ** 2  # (rad/s)²
LINEAR_ACCELERATION_VARIANCE = 0.1 ** 2  # (m/s²)²


def quaternion_from_rpy(roll: float, pitch: float, yaw: float):
    """Return (x, y, z, w) for turning `roll` about x, then `pitch` about y, then `yaw` about z."""
    cr, sr = math.cos(roll / 2), math.sin(roll / 2)
    cp, sp = math.cos(pitch / 2), math.sin(pitch / 2)
    cy, sy = math.cos(yaw / 2), math.sin(yaw / 2)
    return (
        sr * cp * cy - cr * sp * sy,
        cr * sp * cy + sr * cp * sy,
        cr * cp * sy - sr * sp * cy,
        cr * cp * cy + sr * sp * sy,
    )


def diagonal(variance: float):
    return [variance, 0.0, 0.0, 0.0, variance, 0.0, 0.0, 0.0, variance]


class VirtualImuNode(Node):
    """Node /imus/<name>: publishes /imus/<name>/data (sensor_msgs/Imu) at 10 Hz.

    The `roll`, `pitch` and `yaw` parameters (degrees) are the attitude to turn to; the IMU
    turns there at 90°/s about each axis. Each message carries the attitude as a quaternion,
    the turn rate in its own frame (rad/s), the acceleration it feels (at rest only gravity:
    +9.81 m/s² along z when level) and a diagonal covariance for each. The frame is
    <name>_imu. Setting `topic` moves the output.
    """

    def __init__(self, name: str = DEFAULT_IMU_NAME, **kwargs):
        super().__init__(name, namespace=IMU_NAMESPACE, **kwargs)
        self._frame_id = f'{name}_imu'
        for angle, lowest, highest in ANGLES:
            self.declare_parameter(
                angle,
                0.0,
                ParameterDescriptor(
                    description=f'Attitude to turn to: {angle} in degrees',
                    floating_point_range=[
                        FloatingPointRange(from_value=lowest, to_value=highest, step=0.0)
                    ],
                ),
            )
        self.declare_parameter(
            TOPIC_PARAMETER, DEFAULT_TOPIC, ParameterDescriptor(description='Output topic')
        )
        self._output = RewirablePublisher(self, Imu)
        # Where it is now, in degrees. A device started tilted is already there.
        self._attitude = self._target()
        self._stopwatch = Stopwatch(self, 1.0 / PUBLISH_RATE_HZ)
        create_steady_timer(self, 1.0 / PUBLISH_RATE_HZ, self._publish)

    def _target(self):
        return [float(self.get_parameter(angle).value) for angle, _, _ in ANGLES]

    def _turn(self, dt: float):
        """Turn towards the target; return the Euler angle rates in rad/s."""
        max_step = TURN_RATE_DEG_S * dt
        rates = []
        for i, target in enumerate(self._target()):
            step = max(-max_step, min(max_step, target - self._attitude[i]))
            self._attitude[i] += step
            rates.append(math.radians(step) / dt if dt > 0 else 0.0)
        return rates

    def _publish(self):
        now, dt = self._stopwatch.lap()
        roll_rate, pitch_rate, yaw_rate = self._turn(dt)
        roll, pitch, yaw = (math.radians(a) for a in self._attitude)

        message = Imu()
        message.header.stamp = now.to_msg()
        message.header.frame_id = self._frame_id
        o = message.orientation
        o.x, o.y, o.z, o.w = quaternion_from_rpy(roll, pitch, yaw)
        # Euler angle rates seen from the IMU's own axes.
        av = message.angular_velocity
        av.x = roll_rate - yaw_rate * math.sin(pitch)
        av.y = pitch_rate * math.cos(roll) + yaw_rate * math.cos(pitch) * math.sin(roll)
        av.z = -pitch_rate * math.sin(roll) + yaw_rate * math.cos(pitch) * math.cos(roll)
        # An accelerometer at rest feels the floor pushing up against gravity, in its own axes.
        a = message.linear_acceleration
        a.x = -GRAVITY * math.sin(pitch)
        a.y = GRAVITY * math.sin(roll) * math.cos(pitch)
        a.z = GRAVITY * math.cos(roll) * math.cos(pitch)
        message.orientation_covariance = diagonal(ORIENTATION_VARIANCE)
        message.angular_velocity_covariance = diagonal(ANGULAR_VELOCITY_VARIANCE)
        message.linear_acceleration_covariance = diagonal(LINEAR_ACCELERATION_VARIANCE)
        self._output.publish(message)


def main(args=None):
    spin_node(VirtualImuNode, args)
