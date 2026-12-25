"""/world: the room the bases drive in, and the referee who tells how near to things they come."""
import random

from rcl_interfaces.msg import FloatingPointRange, ParameterDescriptor, SetParametersResult
from rclpy.node import Node
from std_msgs.msg import Float32
from std_srvs.srv import Trigger

from kairos_nodes.devices import WORLD_NAME
from kairos_nodes.steady import create_steady_timer
from kairos_nodes.world import parse_pillars, World

PILLARS_PARAMETER = 'pillars'
DEFAULT_PILLARS = ['1.5, 0.0, 0.25']
# A base at full speed goes 5 cm between two of its sensor's measurements; this covers that.
DEFAULT_START_SPREAD_M = 0.03
MAX_START_SPREAD_M = 0.1
PUBLISH_RATE_HZ = 10.0


class WorldNode(Node):
    """Node /world: a 6 m x 4 m room around the bases, there while this node runs.

    The `pillars` parameter (string[]) has one 'x, y, radius' (m) per pillar, eight at most; the
    origin is the middle of the room.

    For each base it sends /world/<base>/clearance (std_msgs/Float32, m) at 10 Hz: the smallest
    gap there was between the base and the nearest wall or pillar since the last message, 0 when
    they touched. It is what really happened, which no sensor of a real robot tells, so it is
    for judging a controller and not for the controller to use.

    The service ~/start_run (std_srvs/Trigger) begins a run for trying the same thing many times:
    it puts every base at rest within `start_spread` (m) of the origin, along x and along y, and
    moves the timers of the bases and of the sensors on them. Without that, all runs would end at
    the same place, and near misses would look safe. Where and when a run starts comes from
    `rng`, which a test gives to get the same runs every time.
    """

    def __init__(
        self, name: str = WORLD_NAME, world: World = None, rng: random.Random = None, **kwargs
    ):
        super().__init__(name, **kwargs)
        self._world = world if world is not None else World()
        self._clearance_publishers = {}
        self.declare_parameter(
            PILLARS_PARAMETER,
            DEFAULT_PILLARS,
            ParameterDescriptor(description='Pillars, each "x, y, radius" in m'),
        )
        self.declare_parameter(
            'start_spread',
            DEFAULT_START_SPREAD_M,
            ParameterDescriptor(
                description='How far from the origin a run starts, at most, in m',
                floating_point_range=[
                    FloatingPointRange(from_value=0.0, to_value=MAX_START_SPREAD_M, step=0.0)
                ],
            ),
        )
        self._random = rng if rng is not None else random.Random()
        self.create_service(Trigger, '~/start_run', self._on_start_run)
        self.add_on_set_parameters_callback(self._reject_bad_pillars)
        self.add_post_set_parameters_callback(self._on_parameters_set)
        self._world.build(parse_pillars(self.get_parameter(PILLARS_PARAMETER).value))
        create_steady_timer(self, 1.0 / PUBLISH_RATE_HZ, self._publish)

    @staticmethod
    def _reject_bad_pillars(params) -> SetParametersResult:
        for param in params:
            if param.name == PILLARS_PARAMETER:
                try:
                    parse_pillars(param.value)
                except ValueError as error:
                    return SetParametersResult(successful=False, reason=str(error))
        return SetParametersResult(successful=True)

    def _on_parameters_set(self, params):
        for param in params:
            if param.name == PILLARS_PARAMETER:
                self._world.build(parse_pillars(param.value))

    def _on_start_run(self, request, response):
        if not self._world.body_names():
            response.message = 'no diff drive to start'
            return response
        self._world.begin_run(float(self.get_parameter('start_spread').value), self._random)
        response.success = True
        response.message = 'started'
        return response

    def _publish(self):
        bases = self._world.body_names()
        for base in self._clearance_publishers.keys() - set(bases):
            self.destroy_publisher(self._clearance_publishers.pop(base))
        for base in bases:
            if base not in self._clearance_publishers:
                self._clearance_publishers[base] = self.create_publisher(
                    Float32, f'~/{base}/clearance', 10
                )
            gap = self._world.take_lowest_clearance(base)
            self._clearance_publishers[base].publish(Float32(data=gap))

    def destroy_node(self):
        self._world.clear()
        return super().destroy_node()
