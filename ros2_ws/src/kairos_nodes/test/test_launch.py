import importlib.util
from pathlib import Path

from launch import LaunchContext
from launch.actions import IncludeLaunchDescription
from launch.utilities import normalize_to_list_of_substitutions, perform_substitutions

LAUNCH_FILE = Path(__file__).resolve().parent.parent / 'launch' / 'kairos.launch.py'


def load_launch_description():
    spec = importlib.util.spec_from_file_location('kairos_launch', LAUNCH_FILE)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.generate_launch_description()


def rosbridge_arguments():
    include = next(
        e for e in load_launch_description().entities if isinstance(e, IncludeLaunchDescription)
    )
    context = LaunchContext()

    def text(value):
        return perform_substitutions(context, normalize_to_list_of_substitutions(value))

    return {text(name): text(value) for name, value in include.launch_arguments}


def test_rosbridge_drops_released_publishers_quickly():
    # rosbridge keeps a publisher for unregister_timeout seconds after the GUI unadvertises it
    # (10 s by default), which leaves the GUI node and the duplicate-publisher warning on
    # screen long after sending stopped.
    timeout = float(rosbridge_arguments()['unregister_timeout'])

    assert 0 < timeout <= 2.0
