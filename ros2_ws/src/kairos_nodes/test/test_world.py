import math
import random

import pytest

from kairos_nodes.diff_drive import Pose
from kairos_nodes.world import BODY_RADIUS, parse_pillars, Pillar, World


def room_with(*pillars):
    world = World()
    world.build(pillars)
    return world


def pose_at(x=0.0, y=0.0, degrees=0.0):
    pose = Pose()
    pose.x, pose.y, pose.yaw = x, y, math.radians(degrees)
    return pose


@pytest.mark.parametrize(
    'degrees, distance', [(0, 3.0), (90, 2.0), (180, 3.0), (-90, 2.0), (45, 2.0 * math.sqrt(2))]
)
def test_a_ray_from_the_middle_of_the_room_ends_at_the_wall(degrees, distance):
    assert math.isclose(room_with().ray(0.0, 0.0, math.radians(degrees)), distance)


def test_a_ray_starts_where_it_is_cast_from():
    world = room_with()

    assert math.isclose(world.ray(1.0, 0.5, 0.0), 2.0)
    assert math.isclose(world.ray(1.0, 0.5, math.radians(90)), 1.5)


def test_a_ray_ends_at_the_nearest_pillar_in_its_way():
    world = room_with(Pillar(2.0, 0.0, 0.3), Pillar(1.0, 0.0, 0.25), Pillar(-1.0, 0.0, 0.25))

    assert math.isclose(world.ray(0.0, 0.0, 0.0), 0.75)
    assert math.isclose(world.ray(0.0, 0.0, math.radians(90)), 2.0)


def test_a_ray_from_inside_a_pillar_or_past_the_wall_goes_nowhere():
    world = room_with(Pillar(1.0, 0.0, 0.25))

    # A sensor on the edge of a base that touches something must not see through it.
    assert world.ray(0.8, 0.0, 0.0) == 0.0
    assert world.ray(3.0001, 0.0, 0.0) == 0.0


def test_clearance_is_from_the_edge_of_the_base_to_the_nearest_thing():
    world = room_with(Pillar(1.0, 0.0, 0.25))

    assert math.isclose(world.clearance(0.0, 0.0), 1.0 - 0.25 - BODY_RADIUS)
    assert math.isclose(world.clearance(-2.5, 0.0), 0.5 - BODY_RADIUS)
    assert math.isclose(world.clearance(0.0, -1.5), 0.5 - BODY_RADIUS)


def test_nothing_is_there_until_the_room_is_built_and_after_it_is_cleared():
    world = World()
    assert not world.is_built
    assert world.ray(0.0, 0.0, 0.0) == math.inf
    assert world.clearance(0.0, 0.0) == math.inf

    world.build([Pillar(1.0, 0.0, 0.25)])
    assert world.is_built
    world.clear()
    assert not world.is_built
    assert world.ray(0.0, 0.0, 0.0) == math.inf


def test_a_base_drives_as_far_as_its_wheels_turned_on_a_free_floor():
    pose = pose_at()

    room_with().drive(pose, 0.05, 0.05)

    assert math.isclose(pose.x, 0.05)
    assert pose.y == 0.0


def test_a_curve_in_the_room_ends_where_it_does_without_one():
    inside, outside = pose_at(), pose_at()

    room_with().drive(inside, 0.10, 0.16)
    World().drive(outside, 0.10, 0.16)

    assert math.isclose(inside.x, outside.x) and math.isclose(inside.y, outside.y)
    assert math.isclose(inside.yaw, outside.yaw)


@pytest.mark.parametrize('pillars, stop', [
    ([], 3.0 - BODY_RADIUS),
    ([Pillar(1.0, 0.0, 0.25)], 0.75 - BODY_RADIUS),
])
def test_a_base_stops_where_it_touches_however_far_it_goes_at_once(pillars, stop):
    world, pose = room_with(*pillars), pose_at()

    world.drive(pose, 5.0, 5.0)

    assert math.isclose(pose.x, stop, abs_tol=1e-4)
    assert 0.0 <= world.clearance(pose.x, pose.y) < 1e-4


def test_a_base_that_touches_can_back_off_and_turn_but_not_go_on():
    world, pose = room_with(), pose_at(x=3.0 - BODY_RADIUS)

    world.drive(pose, 0.05, 0.05)
    assert math.isclose(pose.x, 3.0 - BODY_RADIUS, abs_tol=1e-4)
    world.drive(pose, -0.03, 0.03)
    assert pose.yaw > 0.1
    pose.yaw = 0.0
    world.drive(pose, -0.05, -0.05)
    assert math.isclose(pose.x, 3.0 - BODY_RADIUS - 0.05, abs_tol=1e-4)


def test_a_base_held_by_a_wall_still_turns_so_a_curve_gets_it_free():
    world, pose = room_with(), pose_at(x=3.0 - BODY_RADIUS)

    for _ in range(24):
        world.drive(pose, 0.01, 0.05)

    # Held at first, it turned until it faced away from the wall, then drove off.
    assert world.clearance(pose.x, pose.y) > 0.05


def test_a_base_a_pillar_was_put_on_can_drive_out():
    world, pose = room_with(Pillar(0.1, 0.0, 0.25)), pose_at()

    world.drive(pose, 0.05, 0.05)
    assert pose.x < 0.01
    for _ in range(10):
        world.drive(pose, -0.05, -0.05)
    assert math.isclose(pose.x, -0.5, abs_tol=0.01)


def test_the_lowest_clearance_is_kept_until_it_is_taken():
    world, pose = room_with(), pose_at(x=2.5)
    world.add_body('rover', pose)

    world.drive(pose, 0.5, 0.5)
    world.drive(pose, -0.2, -0.2)

    # It touched the wall and went back before anyone asked.
    assert world.take_lowest_clearance('rover') == 0.0
    assert math.isclose(world.take_lowest_clearance('rover'), 0.2, abs_tol=1e-3)


def test_bodies_come_and_go():
    world, pose = room_with(), pose_at()
    assert world.body('rover') is None

    world.add_body('rover', pose)
    assert world.body('rover') is pose
    assert world.body_names() == ['rover']
    world.remove_body('rover')
    assert world.body('rover') is None
    assert world.body_names() == []


def test_pillars_are_read_from_text():
    assert parse_pillars([]) == []
    assert parse_pillars(['1.5, 0.0, 0.25', '-2,1,0.5']) == [
        Pillar(1.5, 0.0, 0.25), Pillar(-2.0, 1.0, 0.5),
    ]


@pytest.mark.parametrize('text', [
    '', '1.0, 0.0', '1, 0, 0.2, 4', 'a, 0, 0.2', 'nan, 0, 0.2', '0, inf, 0.2',
    '3.1, 0, 0.2', '0, -2.1, 0.2', '0, 0, 0.04', '0, 0, 0.51',
])
def test_pillars_that_cannot_stand_in_the_room_are_refused(text):
    with pytest.raises(ValueError, match='pillar'):
        parse_pillars([text])


def test_more_than_eight_pillars_are_refused():
    assert len(parse_pillars(['1, 0, 0.1'] * 8)) == 8
    with pytest.raises(ValueError, match='8'):
        parse_pillars(['1, 0, 0.1'] * 9)


def test_a_run_begins_for_all_who_take_part_each_in_its_own_way():
    world = World()
    starts = {'rover': [], 'front': []}
    for name, seen in starts.items():
        world.join_runs(name, seen.append)

    for _ in range(200):
        world.begin_run(0.03, random.Random())

    for seen in starts.values():
        assert len(seen) == 200
        for values in ([s.x for s in seen], [s.y for s in seen]):
            assert -0.03 <= min(values) < -0.02 and 0.02 < max(values) <= 0.03
        assert 0.0 <= min(s.beat for s in seen) < 0.1 and 0.9 < max(s.beat for s in seen) < 1.0
    assert all(a.beat != b.beat for a, b in zip(*starts.values()))

    world.leave_runs('front')
    world.begin_run(0.0, random.Random())

    assert len(starts['front']) == 200
    assert (starts['rover'][-1].x, starts['rover'][-1].y) == (0.0, 0.0)
