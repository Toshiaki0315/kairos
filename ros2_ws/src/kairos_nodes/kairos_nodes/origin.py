"""Which web pages may talk to rosbridge, kept free of rclpy.

rosbridge has no authentication, and a WebSocket is not bound to the page's own site: any page
open in a browser on this Mac could connect to ws://localhost:9090, read every topic and send
its own. A browser always says where the page comes from (the Origin header), so rosbridge can
refuse every page but the app's. A program that is no browser sends no Origin and is not
checked: one running on this Mac can do as it likes anyway.
"""
import re

# The built KaiRos.app shows a file; `make dev` shows Vite's dev server on this Mac.
_FILE = 'file://'
_DEV_SERVER = re.compile(r'^http://(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$')


def is_app_origin(origin: str) -> bool:
    """Tell whether a page from `origin` (the Origin header) is the app's own."""
    return origin == _FILE or _DEV_SERVER.match(origin) is not None


def guard(handler) -> None:
    """Make a tornado WebSocket handler class refuse every page but the app's."""
    handler.check_origin = lambda _self, origin: is_app_origin(origin)
