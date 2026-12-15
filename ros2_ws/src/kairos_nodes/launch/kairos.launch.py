"""Launch file for the KaiRos ROS 2 stack.

Starts rosbridge, the device manager (which hosts the sensors, the motors and the safety
controller) and the graph inspector the GUI draws its graph from.
"""
from launch import LaunchDescription
from launch_ros.actions import Node

# Seconds rosbridge keeps a publisher after a client unadvertises it (rosbridge default: 10.0).
# The GUI already waits 2 s of silence before releasing one, so a short delay is enough and
# the GUI node and the duplicate-publisher warning disappear soon after sending stops.
ROSBRIDGE_UNREGISTER_TIMEOUT = 1.0


def generate_launch_description():
    # rosbridge_server's node, started by kairos_nodes so that it refuses web pages that are not
    # the app's (kairos_nodes/rosbridge.py). rosbridge_server's own launch file would start its
    # own executable, so the two nodes of that file are started here instead.
    rosbridge = Node(
        package='kairos_nodes',
        executable='rosbridge_websocket',
        name='rosbridge_websocket',
        output='screen',
        parameters=[{'unregister_timeout': ROSBRIDGE_UNREGISTER_TIMEOUT}],
    )
    rosapi = Node(package='rosapi', executable='rosapi_node', name='rosapi')
    device_manager = Node(
        package='kairos_nodes',
        executable='device_manager',
        output='screen',
        parameters=[{
            'initial_sensors': ['front'],
            'initial_motors': ['main'],
            'start_safety_controller': True,
        }],
    )
    graph_inspector = Node(package='kairos_nodes', executable='graph_inspector', output='screen')
    return LaunchDescription([rosbridge, rosapi, device_manager, graph_inspector])
