import math

import pytest
from rclpy.node import Node
from rclpy.parameter import Parameter
from ros_helpers import spin_until
from std_msgs.msg import Float32

from kairos_nodes.diff_drive import Pose
from kairos_nodes.world import BODY_RADIUS, Pillar, World
from kairos_nodes.world_node import WorldNode


def pillars(*texts):
    return Parameter('pillars', Parameter.Type.STRING_ARRAY, list(texts))


class Probe(Node):
    """Records the clearance of one base."""

    def __init__(self, name='rover'):
        super().__init__('test_probe')
        self.gaps = []
        self.create_subscription(
            Float32, f'/world/{name}/clearance', lambda m: self.gaps.append(m.data), 10
        )


def test_the_node_builds_the_room_with_one_pillar_ahead(ros):
    world = World()
    node = ros.add(WorldNode(world=world))

    assert node.get_fully_qualified_name() == '/world'
    assert world.is_built
    assert math.isclose(world.ray(0.0, 0.0, 0.0), 1.25)


def test_the_room_goes_when_the_node_does(ros):
    world = World()
    node = ros.add(WorldNode(world=world))

    ros.destroy(node)

    assert not world.is_built


def test_pillars_move_when_the_parameter_changes_and_can_all_go(ros):
    world = World()
    node = ros.add(WorldNode(world=world))

    assert node.set_parameters([pillars('1.0, 0.0, 0.25', '-1.0, 0.0, 0.5')])[0].successful
    assert math.isclose(world.ray(0.0, 0.0, 0.0), 0.75)
    assert math.isclose(world.ray(0.0, 0.0, math.pi), 0.5)

    assert node.set_parameters([pillars()])[0].successful
    assert math.isclose(world.ray(0.0, 0.0, 0.0), 3.0)


@pytest.mark.parametrize('text', ['1.0, 0.0', '9, 0, 0.25', '1, 0, 2'])
def test_bad_pillars_are_refused_and_change_nothing(ros, text):
    world = World()
    node = ros.add(WorldNode(world=world))

    result = node.set_parameters([pillars(text)])[0]

    assert not result.successful and 'pillar' in result.reason
    assert math.isclose(world.ray(0.0, 0.0, 0.0), 1.25)


def test_it_sends_how_near_each_base_came(ros):
    world = World()
    node = ros.add(WorldNode(world=world))
    assert node.set_parameters([pillars()])[0].successful
    probe = ros.add(Probe())
    pose = Pose()
    world.add_body('rover', pose)

    free = 2.0 - BODY_RADIUS
    assert spin_until(
        [node, probe],
        lambda: bool(probe.gaps) and math.isclose(probe.gaps[-1], free, rel_tol=1e-6),
    )

    world.build([Pillar(0.4, 0.0, 0.2)])
    world.drive(pose, 0.1, 0.1)
    world.drive(pose, -0.1, -0.1)
    # Touched and gone between two messages, and still told.
    assert spin_until([node, probe], lambda: 0.0 in probe.gaps)


def test_a_base_that_is_gone_is_told_of_no_more(ros):
    world = World()
    node = ros.add(WorldNode(world=world))
    world.add_body('rover', Pose())
    topic = '/world/rover/clearance'
    assert spin_until([node], lambda: node.count_publishers(topic) == 1)

    world.remove_body('rover')

    assert spin_until([node], lambda: node.count_publishers(topic) == 0)
