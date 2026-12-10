/** A node name is also a file name in the container: the same rule as PythonNodeRunner checks. */
export const NODE_NAME_PATTERN = /^[a-z][a-z0-9_]{0,39}$/;

export const DEFAULT_NODE_NAME = 'my_node';

/** What the editor starts with: a node that runs as it is and shows up in the graph. */
export const STARTER_CODE = `import rclpy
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
