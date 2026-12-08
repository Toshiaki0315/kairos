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
    description='Virtual distance sensor, safety controller and motor nodes for KaiRos.',
    license='MIT',
    entry_points={
        'console_scripts': [
            'virtual_distance_sensor = kairos_nodes.distance_sensor:main',
            'safety_controller = kairos_nodes.safety_controller:main',
            'virtual_motor = kairos_nodes.virtual_motor:main',
        ],
    },
)
