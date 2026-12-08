"""Pytest setup shared by all kairos_nodes tests.

Living at the package root makes pytest put this directory on sys.path, so tests
import the source tree directly instead of a possibly stale colcon install.
"""
import os

# Keep test traffic inside this container so a running KaiRos stack on the same
# Docker network cannot publish into (or receive from) the tests.
os.environ.setdefault('ROS_AUTOMATIC_DISCOVERY_RANGE', 'LOCALHOST')
os.environ.setdefault('ROS_DOMAIN_ID', '77')
