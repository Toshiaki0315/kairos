import math

from rclpy.node import Node
from ros_helpers import spin_until
from std_msgs.msg import Float32
from tf2_msgs.msg import TFMessage

from kairos_nodes.servo import ARM_LENGTH_M, BASE_FRAME, VirtualServoNode


class TfProbe(Node):
    """Keeps the newest transform of every child frame seen on /tf."""

    def __init__(self):
        super().__init__('test_tf_probe')
        self.latest = {}
        self.create_subscription(TFMessage, '/tf', self._on_tf, 10)
        self.commands = self.create_publisher(Float32, '/servos/arm/angle', 10)

    def _on_tf(self, msg):
        for transform in msg.transforms:
            self.latest[transform.child_frame_id] = transform

    def yaw_degrees(self, frame):
        rotation = self.latest[frame].transform.rotation
        return math.degrees(2.0 * math.atan2(rotation.z, rotation.w))


def test_servo_publishes_a_frame_for_its_arm_and_one_for_the_tip(ros):
    servo = ros.add(VirtualServoNode('arm'))
    probe = ros.add(TfProbe())

    assert spin_until([servo, probe], lambda: {'arm_arm', 'arm_tip'} <= set(probe.latest))

    arm, tip = probe.latest['arm_arm'], probe.latest['arm_tip']
    # The arm turns about the base; the tip sits at the end of the arm and does not turn again.
    assert arm.header.frame_id == BASE_FRAME == 'base'
    assert tip.header.frame_id == 'arm_arm'
    assert (arm.transform.translation.x, arm.transform.translation.y) == (0.0, 0.0)
    assert (tip.transform.translation.x, tip.transform.translation.y) == (ARM_LENGTH_M, 0.0)
    assert (tip.transform.rotation.z, tip.transform.rotation.w) == (0.0, 1.0)
    assert arm.header.stamp.sec > 0
    assert abs(probe.yaw_degrees('arm_arm') - 90.0) < 1e-3


def test_the_arm_frame_turns_with_the_servo(ros):
    servo = ros.add(VirtualServoNode('arm'))
    probe = ros.add(TfProbe())
    nodes = [servo, probe]

    def turned_to(angle):
        probe.commands.publish(Float32(data=angle))
        return 'arm_arm' in probe.latest and abs(probe.yaw_degrees('arm_arm') - angle) < 1e-3

    assert spin_until(nodes, lambda: turned_to(30.0))
    assert spin_until(nodes, lambda: turned_to(180.0))
    assert spin_until(nodes, lambda: turned_to(0.0))


def test_every_servo_has_frames_of_its_own(ros):
    left = ros.add(VirtualServoNode('left'))
    right = ros.add(VirtualServoNode('right'))
    probe = ros.add(TfProbe())

    wanted = {'left_arm', 'left_tip', 'right_arm', 'right_tip'}
    assert spin_until([left, right, probe], lambda: wanted <= set(probe.latest))
