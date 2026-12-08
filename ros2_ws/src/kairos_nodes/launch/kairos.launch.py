"""Starts rosbridge and the three KaiRos nodes."""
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
    nodes = [
        Node(package='kairos_nodes', executable=name, output='screen')
        for name in ('virtual_distance_sensor', 'safety_controller', 'virtual_motor')
    ]
    return LaunchDescription([rosbridge, *nodes])
