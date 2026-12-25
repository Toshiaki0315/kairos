from action_msgs.msg import GoalStatus
from rclpy.action import ActionClient
from rclpy.node import Node
from ros_helpers import spin_until
from std_msgs.msg import Float32

from kairos_interfaces.action import MoveServo
from kairos_nodes.servo import VirtualServoNode

FAST = 5000.0
SLOW = 20.0


class Mover(Node):
    """Sends goals to /servos/<name>/move and keeps what comes back."""

    def __init__(self, name='arm'):
        super().__init__('test_mover')
        self.client = ActionClient(self, MoveServo, f'/servos/{name}/move')
        self.feedback = []
        self.commands = self.create_publisher(Float32, f'/servos/{name}/angle', 10)

    def send(self, nodes, angle, speed=FAST):
        """Send a goal and wait for the servo's answer; return the goal handle."""
        assert spin_until(nodes, self.client.server_is_ready)
        future = self.client.send_goal_async(
            MoveServo.Goal(angle=angle, speed=speed),
            feedback_callback=lambda m: self.feedback.append(m.feedback),
        )
        assert spin_until(nodes, future.done)
        return future.result()

    def result(self, nodes, handle, timeout=5.0):
        """Wait for the goal to end; return (status, result)."""
        future = handle.get_result_async()
        assert spin_until(nodes, future.done, timeout=timeout)
        return future.result().status, future.result().result


def test_servo_turns_to_the_goal_and_reports_that_it_arrived(ros):
    servo = ros.add(VirtualServoNode('arm'))
    mover = ros.add(Mover())
    nodes = [servo, mover]

    handle = mover.send(nodes, 30.0)
    assert handle.accepted
    status, result = mover.result(nodes, handle)

    assert status == GoalStatus.STATUS_SUCCEEDED
    assert result.angle == 30.0
    assert servo.angle == 30.0


def test_servo_moves_at_the_speed_asked_for_and_sends_feedback_on_the_way(ros):
    servo = ros.add(VirtualServoNode('arm'))
    mover = ros.add(Mover())
    nodes = [servo, mover]

    # 90 -> 100 at 20 degrees per second takes half a second.
    handle = mover.send(nodes, 100.0, speed=SLOW)
    assert not spin_until(nodes, lambda: servo.angle == 100.0, timeout=0.25)
    status, result = mover.result(nodes, handle)

    assert status == GoalStatus.STATUS_SUCCEEDED
    assert result.angle == 100.0
    angles = [f.angle for f in mover.feedback]
    assert len(angles) >= 3
    assert angles == sorted(angles)
    assert all(90.0 < a <= 100.0 for a in angles)
    assert mover.feedback[-1].remaining == 0.0
    assert all(abs(f.remaining - (100.0 - f.angle)) < 1e-3 for f in mover.feedback)


def test_servo_turns_down_as_well_as_up(ros):
    servo = ros.add(VirtualServoNode('arm'))
    mover = ros.add(Mover())
    nodes = [servo, mover]

    handle = mover.send(nodes, 85.0, speed=SLOW)
    status, result = mover.result(nodes, handle)

    assert status == GoalStatus.STATUS_SUCCEEDED
    assert result.angle == 85.0
    assert all(85.0 <= f.angle < 90.0 for f in mover.feedback)


def test_servo_uses_its_usual_speed_when_the_goal_gives_none(ros):
    servo = ros.add(VirtualServoNode('arm'))
    mover = ros.add(Mover())
    nodes = [servo, mover]

    # 90 -> 120 at the usual 60 degrees per second takes half a second.
    handle = mover.send(nodes, 120.0, speed=0.0)
    assert not spin_until(nodes, lambda: servo.angle == 120.0, timeout=0.25)
    status, _ = mover.result(nodes, handle, timeout=2.0)

    assert status == GoalStatus.STATUS_SUCCEEDED


def test_servo_rejects_a_goal_it_cannot_reach(ros):
    servo = ros.add(VirtualServoNode('arm'))
    mover = ros.add(Mover())
    nodes = [servo, mover]

    assert not mover.send(nodes, 181.0).accepted
    assert not mover.send(nodes, -1.0).accepted
    assert not mover.send(nodes, float('nan')).accepted
    assert not mover.send(nodes, 30.0, speed=-5.0).accepted
    assert servo.angle == 90.0


def test_servo_stops_where_it_is_when_the_goal_is_cancelled(ros):
    servo = ros.add(VirtualServoNode('arm'))
    mover = ros.add(Mover())
    nodes = [servo, mover]

    handle = mover.send(nodes, 180.0, speed=SLOW)
    assert spin_until(nodes, lambda: servo.angle > 92.0)
    cancel = handle.cancel_goal_async()
    assert spin_until(nodes, cancel.done)
    assert len(cancel.result().goals_canceling) == 1
    status, result = mover.result(nodes, handle)

    assert status == GoalStatus.STATUS_CANCELED
    assert 92.0 < result.angle < 180.0
    stopped_at = servo.angle
    assert result.angle == stopped_at
    assert not spin_until(nodes, lambda: servo.angle != stopped_at, timeout=0.3)


def test_a_new_goal_takes_over_from_the_one_in_progress(ros):
    servo = ros.add(VirtualServoNode('arm'))
    mover = ros.add(Mover())
    nodes = [servo, mover]

    first = mover.send(nodes, 180.0, speed=SLOW)
    assert spin_until(nodes, lambda: servo.angle > 92.0)
    second = mover.send(nodes, 10.0)

    first_status, _ = mover.result(nodes, first)
    second_status, second_result = mover.result(nodes, second)
    assert first_status == GoalStatus.STATUS_ABORTED
    assert second_status == GoalStatus.STATUS_SUCCEEDED
    assert second_result.angle == 10.0


def test_topic_commands_wait_while_a_goal_is_in_progress(ros):
    servo = ros.add(VirtualServoNode('arm'))
    mover = ros.add(Mover())
    nodes = [servo, mover]

    handle = mover.send(nodes, 100.0, speed=SLOW)
    for _ in range(5):
        mover.commands.publish(Float32(data=0.0))
        spin_until(nodes, lambda: False, timeout=0.02)
    status, result = mover.result(nodes, handle)
    assert status == GoalStatus.STATUS_SUCCEEDED
    assert result.angle == 100.0

    # Once the goal is done, the topic drives the arm again.
    command = Float32(data=45.0)
    assert spin_until(nodes, lambda: mover.commands.publish(command) or servo.angle == 45.0)


def test_a_servo_can_be_removed_while_it_is_moving(ros):
    servo = ros.add(VirtualServoNode('arm'))
    mover = ros.add(Mover())

    mover.send([servo, mover], 180.0, speed=SLOW)
    ros.destroy(servo)

    assert spin_until([mover], lambda: not mover.client.server_is_ready())


def test_a_goal_ends_when_its_servo_is_removed(ros):
    servo = ros.add(VirtualServoNode('arm'))
    mover = ros.add(Mover())
    nodes = [servo, mover]

    handle = mover.send(nodes, 180.0, speed=SLOW)
    result = handle.get_result_async()
    assert spin_until(nodes, lambda: servo.angle > 92.0)
    assert not result.done()
    ros.destroy(servo)

    # Whoever waits for the result would wait for good otherwise: the servo is gone.
    assert spin_until([mover], result.done)
    assert result.result().status == GoalStatus.STATUS_ABORTED
    assert result.result().result.angle == servo.angle
    assert 92.0 < servo.angle < 180.0

    # Nothing of it is left behind that keeps the next servo of that name from working.
    again = ros.add(VirtualServoNode('arm'))
    status, _ = mover.result([again, mover], mover.send([again, mover], 30.0))
    assert status == GoalStatus.STATUS_SUCCEEDED
