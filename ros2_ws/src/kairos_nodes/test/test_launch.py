import importlib.util
from pathlib import Path

from launch_ros.actions import Node

LAUNCH_FILE = Path(__file__).resolve().parent.parent / 'launch' / 'kairos.launch.py'


def load_launch_module():
    spec = importlib.util.spec_from_file_location('kairos_launch', LAUNCH_FILE)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def launched_nodes():
    """(package, executable) of every node the launch file starts."""
    entities = load_launch_module().generate_launch_description().entities
    return [(e.node_package, e.node_executable) for e in entities if isinstance(e, Node)]


def test_rosbridge_drops_released_publishers_quickly():
    # rosbridge keeps a publisher for unregister_timeout seconds after the GUI unadvertises it
    # (10 s by default), which leaves the GUI node and the duplicate-publisher warning on
    # screen long after sending stopped.
    timeout = load_launch_module().ROSBRIDGE_UNREGISTER_TIMEOUT

    assert isinstance(timeout, float)
    assert 0 < timeout <= 2.0


def test_starts_the_rosbridge_that_checks_where_a_page_comes_from():
    # rosbridge_server's own executable lets every web page in a browser on this Mac connect.
    nodes = launched_nodes()

    assert ('kairos_nodes', 'rosbridge_websocket') in nodes
    assert ('rosbridge_server', 'rosbridge_websocket') not in nodes


def test_starts_what_the_gui_needs_beside_rosbridge():
    nodes = launched_nodes()

    assert ('rosapi', 'rosapi_node') in nodes
    assert ('kairos_nodes', 'device_manager') in nodes
    assert ('kairos_nodes', 'graph_inspector') in nodes
    assert len(nodes) == 4
