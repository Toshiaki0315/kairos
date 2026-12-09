"""Starts rosbridge, the safety controller, the device manager (which hosts the sensors and motors)
and the graph inspector the GUI draws its graph from."""
from launch import LaunchDescription
from launch.actions import IncludeLaunchDescription
from launch.launch_description_sources import AnyLaunchDescriptionSource
from launch.substitutions import PathJoinSubstitution
from launch_ros.actions import Node
from launch_ros.substitutions import FindPackageShare


def generate_launch_description():
    rosbridge = IncludeLaunchDescription(
        AnyLaunchDescriptionSource(
            PathJoinSubstitution(
                [FindPackageShare('rosbridge_server'), 'launch', 'rosbridge_websocket_launch.xml']
            )
        )
    )
    safety_controller = Node(package='kairos_nodes', executable='safety_controller', output='screen')
    device_manager = Node(
        package='kairos_nodes',
        executable='device_manager',
        output='screen',
        parameters=[{'initial_sensors': ['front'], 'initial_motors': ['main']}],
    )
    graph_inspector = Node(package='kairos_nodes', executable='graph_inspector', output='screen')
    return LaunchDescription([rosbridge, safety_controller, device_manager, graph_inspector])
