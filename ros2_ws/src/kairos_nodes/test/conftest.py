import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(__file__))

from ros_helpers import RosContext  # noqa: E402


@pytest.fixture
def ros():
    with RosContext() as ctx:
        yield ctx
