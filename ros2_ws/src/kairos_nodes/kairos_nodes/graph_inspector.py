"""/graph_inspector: returns the whole ROS graph (nodes, topics, services) to the GUI in one call."""
import rclpy
from rclpy.node import Node, NodeNameNonExistentError

from kairos_interfaces.msg import GraphNode, GraphService, GraphTopic
from kairos_interfaces.srv import GetGraph


def _full_name(name: str, namespace: str) -> str:
    return f'{namespace.rstrip("/")}/{name}'


class GraphInspectorNode(Node):
    """Serves ~/get_graph (kairos_interfaces/srv/GetGraph).

    rosapi offers the same data, but only as a node list followed by one
    node_details call per node; asking for a node removed in between crashes
    rosapi (Jazzy). Collecting everything here in one call lets a vanished node
    simply be skipped.
    """

    def __init__(self, **kwargs):
        super().__init__('graph_inspector', **kwargs)
        self.create_service(GetGraph, '~/get_graph', self._on_get_graph)

    def collect_nodes(self) -> list:
        nodes = []
        for name, namespace in self.get_node_names_and_namespaces():
            try:
                publishing = self.get_publisher_names_and_types_by_node(name, namespace)
                subscribing = self.get_subscriber_names_and_types_by_node(name, namespace)
            except NodeNameNonExistentError:
                continue  # The node went away while we were looking (e.g. a device was removed).
            nodes.append(
                GraphNode(
                    name=_full_name(name, namespace),
                    publishing=sorted(topic for topic, _ in publishing),
                    subscribing=sorted(topic for topic, _ in subscribing),
                )
            )
        return sorted(nodes, key=lambda n: n.name)

    def collect_topics(self) -> list:
        return [
            GraphTopic(name=topic, type=types[0] if types else '')
            for topic, types in sorted(self.get_topic_names_and_types())
        ]

    def collect_services(self) -> list:
        return [
            GraphService(name=service, type=types[0] if types else '')
            for service, types in sorted(self.get_service_names_and_types())
        ]

    def _on_get_graph(self, _request, response):
        response.nodes = self.collect_nodes()
        response.topics = self.collect_topics()
        response.services = self.collect_services()
        return response


def main(args=None):
    rclpy.init(args=args)
    node = GraphInspectorNode()
    try:
        rclpy.spin(node)
    except KeyboardInterrupt:
        pass
    finally:
        node.destroy_node()
        rclpy.try_shutdown()
