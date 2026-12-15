import rclpy

from kairos_nodes import spin


class FakeNode:

    def __init__(self):
        self.destroyed = False

    def destroy_node(self):
        self.destroyed = True


def test_spin_node_runs_the_node_until_ctrl_c_and_then_tidies_up(monkeypatch):
    calls = []
    node = FakeNode()

    def interrupted(spun):
        calls.append(('spin', spun))
        raise KeyboardInterrupt

    monkeypatch.setattr(rclpy, 'init', lambda args=None: calls.append(('init', args)))
    monkeypatch.setattr(rclpy, 'spin', interrupted)
    monkeypatch.setattr(rclpy, 'try_shutdown', lambda: calls.append(('shutdown', node.destroyed)))

    def make_node():
        calls.append(('make',))
        return node

    spin.spin_node(make_node, args=['--ros-args'])

    # The node is made after rclpy starts, and destroyed before rclpy shuts down.
    assert calls == [
        ('init', ['--ros-args']), ('make',), ('spin', node), ('shutdown', True),
    ]
