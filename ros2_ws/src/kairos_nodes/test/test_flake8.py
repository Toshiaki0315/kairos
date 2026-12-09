"""Code style: the package passes flake8 with the ROS 2 settings (ament_flake8, see flake8.ini)."""
from pathlib import Path

from ament_flake8.main import main_with_errors

PACKAGE_DIR = Path(__file__).resolve().parents[1]
CONFIG = PACKAGE_DIR / 'flake8.ini'


def test_flake8():
    rc, errors = main_with_errors(argv=['--config', str(CONFIG), str(PACKAGE_DIR)])
    assert rc == 0, f'Found {len(errors)} code style errors / warnings:\n' + '\n'.join(errors)
