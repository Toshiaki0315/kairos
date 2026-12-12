"""/world: the room the bases drive in, and the referee who tells how near to things they come."""
from rcl_interfaces.msg import ParameterDescriptor, SetParametersResult
from rclpy.node import Node
from std_msgs.msg import Float32

from kairos_nodes.devices import WORLD_NAME
from kairos_nodes.world import parse_pillars, World

PILLARS_PARAMETER = 'pillars'
DEFAULT_PILLARS = ['1.5, 0.0, 0.25']
PUBLISH_RATE_HZ = 10.0


class WorldNode(Node):
    """Node /world: a 6 m x 4 m room around the bases, there while this node runs.

    The `pillars` parameter (string[]) has one 'x, y, radius' (m) per pillar, eight at most; the
    origin is the middle of the room.

    For each base it sends /world/<base>/clearance (std_msgs/Float32, m) at 10 Hz: the smallest
    gap there was between the base and the nearest wall or pillar since the last message, 0 when
    they touched. It is what really happened, which no sensor of a real robot tells, so it is
    for judging a controller and not for the controller to use.
    """

    def __init__(self, name: str = WORLD_NAME, world: World = None, **kwargs):
        super().__init__(name, **kwargs)
        self._world = world if world is not None else World()
        self._clearance_publishers = {}
        self.declare_parameter(
            PILLARS_PARAMETER,
            DEFAULT_PILLARS,
            ParameterDescriptor(description='Pillars, each "x, y, radius" in m'),
        )
        self.add_on_set_parameters_callback(self._reject_bad_pillars)
        self.add_post_set_parameters_callback(self._on_parameters_set)
        self._world.build(parse_pillars(self.get_parameter(PILLARS_PARAMETER).value))
        self.create_timer(1.0 / PUBLISH_RATE_HZ, self._publish)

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
