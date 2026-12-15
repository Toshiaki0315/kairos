from glob import glob

from setuptools import find_packages, setup

package_name = 'kairos_nodes'

setup(
    name=package_name,
    version='0.1.0',
    packages=find_packages(exclude=['test']),
    data_files=[
        ('share/ament_index/resource_index/packages', ['resource/' + package_name]),
        ('share/' + package_name, ['package.xml']),
        ('share/' + package_name + '/launch', glob('launch/*.launch.py')),
    ],
    install_requires=['setuptools'],
    zip_safe=True,
    description=(
        'Virtual devices (sensors, motors, switches, LEDs, thermometers, light sensors, '
        'ultrasonic range finders, '
        'converters, servos, buzzers, color sensors, IMUs, LiDARs, GPS receivers, '
        'stepper motors, BLDC motors, linear actuators, differential drive bases), '
        'a safety controller and a device manager for KaiRos.'
    ),
    license='MIT',
    entry_points={
        'console_scripts': [
            'virtual_distance_sensor = kairos_nodes.distance_sensor:main',
            'safety_controller = kairos_nodes.safety_controller:main',
            'virtual_motor = kairos_nodes.virtual_motor:main',
            'virtual_switch = kairos_nodes.switch:main',
            'virtual_led = kairos_nodes.led:main',
            'virtual_thermometer = kairos_nodes.thermometer:main',
            'virtual_light_sensor = kairos_nodes.light_sensor:main',
            'virtual_ultrasonic = kairos_nodes.ultrasonic:main',
            'threshold_converter = kairos_nodes.converter:main',
            'virtual_servo = kairos_nodes.servo:main',
            'virtual_buzzer = kairos_nodes.buzzer:main',
            'virtual_color_sensor = kairos_nodes.color_sensor:main',
            'virtual_imu = kairos_nodes.imu:main',
            'virtual_lidar = kairos_nodes.lidar:main',
            'virtual_gps = kairos_nodes.gps:main',
            'virtual_stepper = kairos_nodes.stepper:main',
            'virtual_bldc_motor = kairos_nodes.bldc_motor:main',
            'virtual_linear_actuator = kairos_nodes.linear_actuator:main',
            'virtual_diff_drive = kairos_nodes.diff_drive:main',
            'device_manager = kairos_nodes.device_manager:main',
            'graph_inspector = kairos_nodes.graph_inspector:main',
            'rosbridge_websocket = kairos_nodes.rosbridge:main',
        ],
    },
)
