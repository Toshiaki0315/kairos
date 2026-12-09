from rclpy.node import Node
from ros_helpers import spin_until

from kairos_interfaces.srv import GetGraph
from kairos_nodes.distance_sensor import DistanceSensorNode
from kairos_nodes.graph_inspector import GraphInspectorNode
from kairos_nodes.virtual_motor import VirtualMotorNode


def call_get_graph(ros, inspector, *others):
    client_node = ros.add(Node('test_graph_client'))
    client = client_node.create_client(GetGraph, '/graph_inspector/get_graph')
    nodes = [inspector, client_node, *others]
    assert spin_until(nodes, client.service_is_ready)
    future = client.call_async(GetGraph.Request())
    assert spin_until(nodes, future.done)
    return future.result()


def find(response, name):
    return next((n for n in response.nodes if n.name == name), None)


def test_reports_every_node_with_its_topics(ros):
    inspector = ros.add(GraphInspectorNode())
    sensor = ros.add(DistanceSensorNode('front'))
    motor = ros.add(VirtualMotorNode('main'))
    # Discovery is asynchronous: wait until the inspector sees both devices.
    assert spin_until(
        [inspector, sensor, motor],
        lambda: {'/sensors/front', '/motors/main'} <= {n.name for n in inspector.collect_nodes()},
    )

    response = call_get_graph(ros, inspector, sensor, motor)

    assert '/sensors/front/distance' in find(response, '/sensors/front').publishing
    assert '/motors/main/cmd_vel' in find(response, '/motors/main').subscribing
    types = {t.name: t.type for t in response.topics}
    assert types['/sensors/front/distance'] == 'std_msgs/msg/Float32'
    assert types['/motors/main/cmd_vel'] == 'geometry_msgs/msg/Twist'


def test_skips_a_node_that_vanishes_while_collecting(ros, monkeypatch):
    from rclpy.node import NodeNameNonExistentError

    inspector = ros.add(GraphInspectorNode())
    sensor = ros.add(DistanceSensorNode('front'))
    gone = ros.add(DistanceSensorNode('gone'))
    assert spin_until(
        [inspector, sensor, gone],
        lambda: {'/sensors/front', '/sensors/gone'} <= {n.name for n in inspector.collect_nodes()},
    )
    real = inspector.get_publisher_names_and_types_by_node

    def flaky(name, namespace, *args, **kwargs):
        if name == 'gone':
            raise NodeNameNonExistentError('gone')
        return real(name, namespace, *args, **kwargs)

    monkeypatch.setattr(inspector, 'get_publisher_names_and_types_by_node', flaky)

    names = {n.name for n in inspector.collect_nodes()}

    assert '/sensors/front' in names
    assert '/sensors/gone' not in names


def test_reports_services_with_their_types(ros):
    inspector = ros.add(GraphInspectorNode())
    sensor = ros.add(DistanceSensorNode('front'))
    assert spin_until(
        [inspector, sensor],
        lambda: '/sensors/front/set_parameters' in {s.name for s in inspector.collect_services()},
    )

    response = call_get_graph(ros, inspector, sensor)

    types = {s.name: s.type for s in response.services}
    assert types['/graph_inspector/get_graph'] == 'kairos_interfaces/srv/GetGraph'
    assert types['/sensors/front/set_parameters'] == 'rcl_interfaces/srv/SetParameters'
    assert [s.name for s in response.services] == sorted(types)
