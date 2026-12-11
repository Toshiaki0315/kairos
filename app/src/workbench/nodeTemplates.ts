/** A node name is also a file name in the container: the same rule as PythonNodeRunner checks. */
export const NODE_NAME_PATTERN = /^[a-z][a-z0-9_]{0,39}$/;

export interface NodeTemplate {
  id: string;
  /** What the node does with data, as the learner sees it in the list. */
  label: string;
  description: string;
  /** The node's name: the name field of the editor, and the ROS node name in the code. */
  name: string;
  code: string;
}

const TALKER = `import rclpy
from rclpy.executors import ExternalShutdownException
from rclpy.node import Node
from std_msgs.msg import Float32


class MyNode(Node):
    """1 秒ごとに、1 ずつ増える数を /my_node/value に送るノード。"""

    def __init__(self):
        super().__init__('my_node')
        self.publisher = self.create_publisher(Float32, '/my_node/value', 10)
        self.count = 0.0
        self.create_timer(1.0, self.tick)

    def tick(self):
        self.count += 1.0
        self.publisher.publish(Float32(data=self.count))
        print(f'送信: {self.count}')


def main():
    rclpy.init()
    node = MyNode()
    try:
        rclpy.spin(node)
    except (KeyboardInterrupt, ExternalShutdownException):
        pass  # 「停止」が押された


main()
`;

const LISTENER = `import rclpy
from rclpy.executors import ExternalShutdownException
from rclpy.node import Node
from std_msgs.msg import Float32


class MyListener(Node):
    """距離センサー front の値を受け取って表示するノード。"""

    def __init__(self):
        super().__init__('my_listener')
        self.create_subscription(Float32, '/sensors/front/distance', self.on_distance, 10)

    def on_distance(self, message):
        print(f'距離: {message.data:.0f} cm')


def main():
    rclpy.init()
    node = MyListener()
    try:
        rclpy.spin(node)
    except (KeyboardInterrupt, ExternalShutdownException):
        pass  # 「停止」が押された


main()
`;

const CONVERTER = `import rclpy
from rclpy.executors import ExternalShutdownException
from rclpy.node import Node
from std_msgs.msg import Bool, Float32

NEAR_CM = 30.0


class MyConverter(Node):
    """距離センサー front の値が NEAR_CM 以下なら true を /my_converter/near に送るノード。"""

    def __init__(self):
        super().__init__('my_converter')
        self.publisher = self.create_publisher(Bool, '/my_converter/near', 10)
        self.create_subscription(Float32, '/sensors/front/distance', self.on_distance, 10)
        self.near = None

    def on_distance(self, message):
        near = message.data <= NEAR_CM
        self.publisher.publish(Bool(data=near))
        if near != self.near:
            self.near = near
            print(f'距離 {message.data:.0f} cm → {"近い" if near else "遠い"}')


def main():
    rclpy.init()
    node = MyConverter()
    try:
        rclpy.spin(node)
    except (KeyboardInterrupt, ExternalShutdownException):
        pass  # 「停止」が押された


main()
`;

const SONAR = `import math

import rclpy
from rclpy.executors import ExternalShutdownException
from rclpy.node import Node
from sensor_msgs.msg import Range
from std_msgs.msg import Float32


class MySonar(Node):
    """超音波距離センサー rear の距離（m）を cm に直して /my_sonar/distance に送るノード。"""

    def __init__(self):
        super().__init__('my_sonar')
        self.publisher = self.create_publisher(Float32, '/my_sonar/distance', 10)
        self.create_subscription(Range, '/ultrasonics/rear/range', self.on_range, 10)

    def on_range(self, message):
        if math.isinf(message.range):
            # 測れる範囲の外: +inf は反射が返ってこない（遠い）、-inf は近すぎる。
            far = message.range > 0
            cm = message.max_range * 100.0 if far else message.min_range * 100.0
            print(f'範囲外（{"遠すぎる" if far else "近すぎる"}）→ {cm:.0f} cm として送る')
        else:
            cm = message.range * 100.0
            print(f'距離: {message.range:.3f} m → {cm:.1f} cm')
        self.publisher.publish(Float32(data=cm))


def main():
    rclpy.init()
    node = MySonar()
    try:
        rclpy.spin(node)
    except (KeyboardInterrupt, ExternalShutdownException):
        pass  # 「停止」が押された


main()
`;

/** Starting points for a node of one's own, from the simplest up. */
export const NODE_TEMPLATES: readonly NodeTemplate[] = [
  {
    id: 'talker',
    label: '送るだけ',
    description: '1 秒ごとに、1 ずつ増える数を /my_node/value に送ります。',
    name: 'my_node',
    code: TALKER,
  },
  {
    id: 'listener',
    label: '受けるだけ',
    description: '距離センサー front の値を受け取って表示します。',
    name: 'my_listener',
    code: LISTENER,
  },
  {
    id: 'converter',
    label: '受けて加工して送る',
    description:
      '距離が 30 cm 以下なら true を /my_converter/near に送ります。グラフでこのトピックから LED やブザーへ線を引くと、近づいたときに点きます。',
    name: 'my_converter',
    code: CONVERTER,
  },
  {
    id: 'sonar',
    label: '超音波の距離を cm に直す',
    description:
      '超音波距離センサー rear の sensor_msgs/Range（m）を受け、cm に直して /my_sonar/distance に Float32 で送ります。測れる範囲の外（±inf）は、測れる範囲の端の値にします。安全制御の extra_sensor_topics にこのトピックを足すと、距離センサーと同じに読まれます。',
    name: 'my_sonar',
    code: SONAR,
  },
];

export function templateById(id: string): NodeTemplate {
  const template = NODE_TEMPLATES.find((t) => t.id === id);
  if (!template) throw new Error(`unknown template: ${id}`);
  return template;
}

/** What the editor starts with: a node that runs as it is and shows up in the graph. */
export const DEFAULT_NODE_NAME = NODE_TEMPLATES[0].name;
export const STARTER_CODE = NODE_TEMPLATES[0].code;
