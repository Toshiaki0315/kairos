"""Launch file for the KaiRos ROS 2 stack.

Starts rosbridge, the device manager (which hosts the sensors, the motors and the safety
controller) and the graph inspector the GUI draws its graph from.
"""
from launch import LaunchDescription
from launch.actions import IncludeLaunchDescription
from launch.launch_description_sources import AnyLaunchDescriptionSource
from launch.substitutions import PathJoinSubstitution
from launch_ros.actions import Node
from launch_ros.substitutions import FindPackageShare

# Seconds rosbridge keeps a publisher after a client unadvertises it (rosbridge default: 10.0).
# The GUI already waits 2 s of silence before releasing one, so a short delay is enough and
# the GUI node and the duplicate-publisher warning disappear soon after sending stops.
ROSBRIDGE_UNREGISTER_TIMEOUT = '1.0'


def generate_launch_description():
    rosbridge = IncludeLaunchDescription(
        AnyLaunchDescriptionSource(
            PathJoinSubstitution(
                [FindPackageShare('rosbridge_server'), 'launch', 'rosbridge_websocket_launch.xml']
            )
        ),
        launch_arguments={'unregister_timeout': ROSBRIDGE_UNREGISTER_TIMEOUT}.items(),
    )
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
    return LaunchDescription([rosbridge, device_manager, graph_inspector])
