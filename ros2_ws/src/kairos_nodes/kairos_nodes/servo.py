"""Virtual servo: turns its arm to the angle it receives, within 0 to 180 degrees."""
import math

from rcl_interfaces.msg import ParameterDescriptor
import rclpy
from rclpy.action import ActionServer, CancelResponse, GoalResponse
from rclpy.node import Node
from rclpy.task import Future
from std_msgs.msg import Float32

from kairos_interfaces.action import MoveServo
from kairos_nodes.topics import (
    full_topic_name,
    on_topic_changed,
    reject_invalid_topic,
    TOPIC_PARAMETER,
)

SERVO_NAMESPACE = '/servos'
DEFAULT_SERVO_NAME = 'arm'
DEFAULT_TOPIC = '~/angle'
MIN_ANGLE = 0.0
MAX_ANGLE = 180.0
START_ANGLE = 90.0
# The angle the arm is really at, published like the sensors at 10 Hz.
POSITION_TOPIC = '~/position'
POSITION_PERIOD_S = 0.1
# The action that turns the arm at a speed, with feedback on the way.
MOVE_ACTION = '~/move'
DEFAULT_SPEED = 60.0
STEP_PERIOD_S = 0.05


class VirtualServoNode(Node):
    """Node /servos/<name>: subscribes to /servos/<name>/angle and keeps the arm angle in `angle`.

    Like a hobby servo it cannot turn past its end stops: inputs outside 0-180 are clamped, and
    it warns once each time the input leaves that range. Setting `topic` makes it follow another
    Float32 topic, e.g. a distance sensor.

    It publishes the angle its arm is really at on /servos/<name>/position (std_msgs/Float32),
    so the command and the result can be compared. That topic does not move with `topic`.

    The action /servos/<name>/move (kairos_interfaces/action/MoveServo) turns the arm to an angle
    at a speed instead of at once. It sends feedback while the arm turns, can be cancelled (the
    arm stops where it is), and rejects an angle outside 0-180. A new goal takes over from the
    one in progress, which ends as aborted. Topic commands wait while a goal is in progress.
    """

    def __init__(self, name: str = DEFAULT_SERVO_NAME, **kwargs):
        super().__init__(name, namespace=SERVO_NAMESPACE, **kwargs)
        self.angle = START_ANGLE
        self._out_of_range = False
        self.declare_parameter(
            TOPIC_PARAMETER, DEFAULT_TOPIC, ParameterDescriptor(description='Input topic')
        )
        self.add_on_set_parameters_callback(lambda params: reject_invalid_topic(self, params))
        self.add_post_set_parameters_callback(
            lambda params: on_topic_changed(params, self._rewire)
        )
        self._subscription = None
        self._rewire(self.get_parameter(TOPIC_PARAMETER).value)
        self._position_publisher = self.create_publisher(
            Float32, full_topic_name(self, POSITION_TOPIC), 10
        )
        self.create_timer(POSITION_PERIOD_S, self._publish_position)
        # The goal in progress and the future its execution waits on, or None.
        self._move = None
        self._action_server = ActionServer(
            self,
            MoveServo,
            full_topic_name(self, MOVE_ACTION),
            execute_callback=self._execute,
            goal_callback=self._on_goal,
            handle_accepted_callback=self._on_accepted,
            cancel_callback=lambda _goal_handle: CancelResponse.ACCEPT,
        )
        self.create_timer(STEP_PERIOD_S, self._step)

    def destroy_node(self):
        self._action_server.destroy()
        return super().destroy_node()

    def _rewire(self, topic: str):
        if self._subscription is not None:
            self.destroy_subscription(self._subscription)
        self._subscription = self.create_subscription(
            Float32, full_topic_name(self, topic), self._on_angle, 10
        )

    def _on_goal(self, goal: MoveServo.Goal):
        reachable = MIN_ANGLE <= goal.angle <= MAX_ANGLE  # False for NaN too
        if not reachable or math.isnan(goal.speed) or goal.speed < 0.0:
            self.get_logger().warning(
                f'rejected a goal: angle {goal.angle:.1f}, speed {goal.speed:.1f}'
            )
            return GoalResponse.REJECT
        return GoalResponse.ACCEPT

    def _on_accepted(self, goal_handle):
        if self._move is not None:
            # One arm cannot go two ways: the newer goal wins.
            self._move[1].set_result('aborted')
        self._move = (goal_handle, Future())
        goal_handle.execute()

    async def _execute(self, goal_handle):
        # The arm is turned by _step, a little on every tick, so the node keeps answering.
        outcome = await self._move[1]
        if outcome == 'succeeded':
            goal_handle.succeed()
        elif outcome == 'canceled':
            goal_handle.canceled()
        else:
            goal_handle.abort()
        return MoveServo.Result(angle=float(self.angle))

    def _step(self):
        if self._move is None:
            return
        goal_handle, done = self._move
        if done.done():
            return
        if goal_handle.is_cancel_requested:
            self._finish('canceled')
            return
        goal = goal_handle.request
        target = float(goal.angle)
        reach = (goal.speed or DEFAULT_SPEED) * STEP_PERIOD_S
        distance = target - self.angle
        if abs(distance) <= reach:
            self.angle = target
        else:
            self.angle += math.copysign(reach, distance)
        goal_handle.publish_feedback(
            MoveServo.Feedback(angle=float(self.angle), remaining=abs(target - self.angle))
        )
        if self.angle == target:
            self._finish('succeeded')

    def _finish(self, outcome: str):
        done = self._move[1]
        self._move = None
        done.set_result(outcome)

    def _on_angle(self, msg: Float32):
        if self._move is not None:
            return
        clamped = min(max(msg.data, MIN_ANGLE), MAX_ANGLE)
        out_of_range = clamped != msg.data
        if out_of_range and not self._out_of_range:
            self.get_logger().warning(
                f'angle {msg.data:.1f} is outside {MIN_ANGLE:.0f}-{MAX_ANGLE:.0f}: '
                f'holding at {clamped:.0f}'
            )
        self._out_of_range = out_of_range
        self.angle = clamped

    def _publish_position(self):
        self._position_publisher.publish(Float32(data=float(self.angle)))


def main(args=None):
    rclpy.init(args=args)
    node = VirtualServoNode()
    try:
        rclpy.spin(node)
    except KeyboardInterrupt:
        pass
    finally:
        node.destroy_node()
        rclpy.try_shutdown()
