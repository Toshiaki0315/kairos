"""/rosbridge_websocket: rosbridge_server's own node, refusing web pages that are not the app's.

rosbridge_server accepts a WebSocket from any page (its check_origin always says yes) and has
no parameter to change that. This runs its executable in this process, after replacing that
check; everything else, the parameters included, is rosbridge_server's.
"""
import os
import runpy

from ament_index_python.packages import get_package_prefix
from rosbridge_server import RosbridgeWebSocket

from kairos_nodes.origin import guard


def main():
    guard(RosbridgeWebSocket)
    script = os.path.join(
        get_package_prefix('rosbridge_server'), 'lib', 'rosbridge_server', 'rosbridge_websocket'
    )
    runpy.run_path(script, run_name='__main__')


if __name__ == '__main__':
    main()
