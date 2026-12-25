"""/safety_controller: stops every motor and diff drive when the nearest obstacle is too close."""
import math
import time

from geometry_msgs.msg import Twist
from rcl_interfaces.msg import ParameterDescriptor, SetParametersResult
from rclpy.node import Node
from rclpy.parameter import Parameter
from rclpy.validate_full_topic_name import validate_full_topic_name
from sensor_msgs.msg import Range
from std_msgs.msg import Bool, Float32

from kairos_nodes.safety_logic import (
    compute_linear_x,
    DEFAULT_CRUISE_SPEED,
    DEFAULT_SENSOR_TIMEOUT,
    DEFAULT_THRESHOLD,
    distance_or_none,
    fresh_readings,
    range_to_cm,
    receiver_from_topic,
    sensor_name_from_topic,
    sensor_types,
    silent_sensors,
    ultrasonic_name_from_topic,
)
from kairos_nodes.spin import spin_node
from kairos_nodes.steady import create_steady_timer

DISCOVERY_PERIOD_S = 0.5
PUBLISH_RATE_HZ = 10.0
EMERGENCY_STOP_TOPIC = '/emergency_stop'
_TOPIC_LISTS = ('extra_sensor_topics', 'extra_motor_topics')
_NUMBERS = ('threshold', 'cruise_speed', 'sensor_timeout')
_MESSAGE_TYPES = {'float32': Float32, 'range': Range}


class SafetyControllerNode(Node):
    """Fans in every distance topic and fans out to every motor cmd_vel topic.

    Sensors and motors can come and go at runtime, so the controller looks them up
    in the ROS graph every DISCOVERY_PERIOD_S: a sensor counts while
    /sensors/<name>/distance (Float32, cm) or /ultrasonics/<name>/range
    (sensor_msgs/Range, m) has a publisher, a motor while the node /motors/<name>
    subscribes to /motors/<name>/cmd_vel, and a diff drive base the same way under
    /diff_drives. Topics listed in extra_sensor_topics and
    extra_motor_topics are used as well, so remapped devices can be wired back in.
    A sensor topic is listened to only while someone sends on it, as the type they
    send (Float32 in cm or Range in m): the device manager hosts the devices and the
    controller in one process, where a sender of another type could not be created on
    a topic the controller already listens to. When both types are sent on a topic, the
    controller goes on with the one it reads, and skips a type it cannot listen for.

    Parameters (changeable at runtime from the GUI):
      enabled (bool): when false the safety stop is bypassed.
      threshold (float): stop at or below this distance in cm.
      cruise_speed (float): linear.x sent when the path is clear.
      sensor_timeout (float): readings older than this (s) are ignored.
      stop_on_silence (bool): when true, one sensor without a reading that young stops
        the motors, however far the others see. By default only the others decide then.
      extra_sensor_topics, extra_motor_topics (string[]): additional wiring.

    True on /emergency_stop stops every motor, whatever the parameters say.
    """

    def __init__(self, **kwargs):
        super().__init__('safety_controller', **kwargs)
        self.declare_parameter(
            'enabled', True, ParameterDescriptor(description='Enable the safety stop')
        )
        self.declare_parameter(
            'threshold', DEFAULT_THRESHOLD, ParameterDescriptor(description='Stop distance in cm')
        )
        self.declare_parameter(
            'cruise_speed',
            DEFAULT_CRUISE_SPEED,
            ParameterDescriptor(description='linear.x when clear'),
        )
        self.declare_parameter(
            'sensor_timeout',
            DEFAULT_SENSOR_TIMEOUT,
            ParameterDescriptor(description='Ignore readings older than this many seconds'),
        )
        self.declare_parameter(
            'stop_on_silence',
            False,
            ParameterDescriptor(description='Stop when any sensor has no reading that young'),
        )
        for name in _TOPIC_LISTS:
            self.declare_parameter(
                name,
                Parameter.Type.STRING_ARRAY,
                ParameterDescriptor(description='Additional topics to wire in'),
            )
        self.add_on_set_parameters_callback(self._validate_parameters)

        self._sensor_subscriptions = {}
        self._sensor_types = {}
        self._unread_types = set()
        self._readings = {}
        self._motor_publishers = {}
        self._refused_motor_topics = set()
        self._emergency_stop = False
        self.create_subscription(Bool, EMERGENCY_STOP_TOPIC, self._on_emergency_stop, 10)
        create_steady_timer(self, DISCOVERY_PERIOD_S, self._discover)
        create_steady_timer(self, 1.0 / PUBLISH_RATE_HZ, self._publish)
        self._discover()

    def _topic_list(self, name):
        return list(self.get_parameter_or(name, Parameter(name, value=[])).value or [])

    def _validate_parameters(self, params):
        for param in params:
            if param.name in _TOPIC_LISTS:
                for topic in param.value or []:
                    try:
                        validate_full_topic_name(topic)
                    except Exception:
                        return SetParametersResult(
                            successful=False, reason=f'invalid topic name: {topic!r}'
                        )
            if param.name in _NUMBERS and not math.isfinite(param.value):
                # NaN would make every comparison false: no obstacle would ever be near enough.
                return SetParametersResult(
                    successful=False, reason=f'{param.name} must be a finite number'
                )
            if param.name == 'sensor_timeout' and param.value <= 0:
                return SetParametersResult(
                    successful=False, reason='sensor_timeout must be positive'
                )
        return SetParametersResult(successful=True)

    def _discover(self):
        candidates = set(self._topic_list('extra_sensor_topics'))
        motor_topics = set(self._topic_list('extra_motor_topics'))
        for topic, _types in self.get_topic_names_and_types():
            if sensor_name_from_topic(topic) or ultrasonic_name_from_topic(topic):
                candidates.add(topic)
            receiver = receiver_from_topic(topic)
            if receiver and self._receiver_node_subscribes(*receiver, topic):
                motor_topics.add(topic)

        # Each topic someone sends a reading on, with the message types they send.
        sent_types = {}
        for topic in candidates:
            senders = self.get_publishers_info_by_topic(topic)
            kinds = sensor_types(info.topic_type for info in senders)
            if kinds:
                sent_types[topic] = [_MESSAGE_TYPES[kind] for kind in kinds]
        for topic in list(self._sensor_subscriptions):
            if self._sensor_types[topic] not in sent_types.get(topic, []):
                self._remove_sensor(topic)
        self._unread_types &= {(topic, sent) for topic in sent_types for sent in sent_types[topic]}
        for topic, message_types in sent_types.items():
            if topic not in self._sensor_subscriptions:
                self._add_sensor(topic, message_types)
            for message_type in message_types:
                if topic in self._sensor_types and self._sensor_types[topic] is not message_type:
                    reading = self._sensor_types[topic].__name__
                    self._say_unread(topic, message_type, f'reading the {reading} sent there')

        for topic in motor_topics - self._motor_publishers.keys() - self._refused_motor_topics:
            try:
                self._motor_publishers[topic] = self.create_publisher(Twist, topic, 10)
            except Exception as error:  # the topic carries another type of message
                # Said once; it is tried again when the topic is listed anew.
                self._refused_motor_topics.add(topic)
                self.get_logger().error(f'cannot send commands on {topic}: {error}')
                continue
            self.get_logger().info(f'motor topic added: {topic}')
        self._refused_motor_topics &= motor_topics
        for topic in self._motor_publishers.keys() - motor_topics:
            self.destroy_publisher(self._motor_publishers.pop(topic))
            self.get_logger().info(f'motor topic removed: {topic}')

    def _add_sensor(self, topic: str, message_types):
        """Listen for the first of the types that can be listened for; try again next round."""
        for message_type in message_types:
            if message_type is Range:
                def callback(msg):
                    self._on_reading(topic, range_to_cm(msg.range))
            else:
                def callback(msg):
                    self._on_reading(topic, distance_or_none(msg.data))
            try:
                subscription = self.create_subscription(message_type, topic, callback, 10)
            except Exception as error:  # this process has the topic with another type
                self._say_unread(topic, message_type, error)
                continue
            self._sensor_subscriptions[topic] = subscription
            self._sensor_types[topic] = message_type
            self.get_logger().info(f'sensor topic added: {topic}')
            return

    def _say_unread(self, topic: str, message_type, reason):
        # Said once, until the type is no longer sent there.
        if (topic, message_type) not in self._unread_types:
            self._unread_types.add((topic, message_type))
            self.get_logger().error(f'not reading {message_type.__name__} on {topic}: {reason}')

    def _remove_sensor(self, topic: str):
        self.destroy_subscription(self._sensor_subscriptions.pop(topic))
        del self._sensor_types[topic]
        self._readings.pop(topic, None)
        self.get_logger().info(f'sensor topic removed: {topic}')

    def _receiver_node_subscribes(self, namespace: str, name: str, topic: str) -> bool:
        # Only the node <namespace>/<name> counts. Observers such as rosbridge (which
        # subscribes to every topic the GUI draws) or `ros2 topic echo` must not, or
        # a removed motor's topic would be kept alive by our own publisher.
        return any(
            info.node_namespace == namespace and info.node_name == name
            for info in self.get_subscriptions_info_by_topic(topic)
        )

    def _on_reading(self, topic: str, distance_cm):
        if topic in self._sensor_subscriptions and distance_cm is not None:
            self._readings[topic] = (distance_cm, time.monotonic())

    def _on_emergency_stop(self, msg: Bool):
        if msg.data != self._emergency_stop:
            self.get_logger().warning(f'emergency stop {"engaged" if msg.data else "released"}')
        self._emergency_stop = msg.data

    def _publish(self):
        cmd = Twist()
        now = time.monotonic()
        sensor_timeout = self.get_parameter('sensor_timeout').value
        silent = silent_sensors(self._sensor_subscriptions, self._readings, now, sensor_timeout)
        cmd.linear.x = compute_linear_x(
            fresh_readings(self._readings, now, sensor_timeout),
            enabled=self.get_parameter('enabled').value,
            threshold=self.get_parameter('threshold').value,
            cruise_speed=self.get_parameter('cruise_speed').value,
            emergency_stop=self._emergency_stop,
            any_silent=self.get_parameter('stop_on_silence').value and bool(silent),
        )
        for publisher in self._motor_publishers.values():
            publisher.publish(cmd)


def main(args=None):
    spin_node(SafetyControllerNode, args)
