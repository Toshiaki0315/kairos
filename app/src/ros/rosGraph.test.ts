import { describe, it, expect } from 'vitest';
import { FakeRosClient } from './testing/FakeRosClient';
import { fetchRosGraph } from './rosGraph';

type Details = Record<string, { publishing: string[]; subscribing: string[] }>;

function clientWithGraph(details: Details) {
  const client = new FakeRosClient();
  client.services.set('/graph_inspector/get_graph', () => ({
    nodes: Object.entries(details).map(([name, d]) => ({ name, ...d })),
    topics: [
      { name: '/client_count', type: 'std_msgs/msg/Int32' },
      { name: '/motors/main/cmd_vel', type: 'geometry_msgs/msg/Twist' },
      { name: '/parameter_events', type: 'rcl_interfaces/msg/ParameterEvent' },
      { name: '/rosout', type: 'rcl_interfaces/msg/Log' },
      { name: '/sensors/front/distance', type: 'std_msgs/msg/Float32' },
    ],
  }));
  return client;
}

describe('fetchRosGraph', () => {
  it('reads the graph from /graph_inspector in one call', async () => {
    const client = clientWithGraph({
      '/sensors/front': { publishing: ['/parameter_events', '/rosout', '/sensors/front/distance'], subscribing: [] },
      '/safety_controller': {
        publishing: ['/motors/main/cmd_vel', '/rosout'],
        subscribing: ['/parameter_events', '/sensors/front/distance'],
      },
      '/motors/main': { publishing: ['/rosout'], subscribing: ['/motors/main/cmd_vel'] },
    });

    const graph = await fetchRosGraph(client);

    expect(client.callService).toHaveBeenCalledTimes(1);
    expect(client.callService).toHaveBeenCalledWith('/graph_inspector/get_graph', 'kairos_interfaces/srv/GetGraph', {});
    expect(graph).toEqual({
      nodes: [
        { name: '/motors/main', publishing: [], subscribing: ['/motors/main/cmd_vel'] },
        { name: '/safety_controller', publishing: ['/motors/main/cmd_vel'], subscribing: ['/sensors/front/distance'] },
        { name: '/sensors/front', publishing: ['/sensors/front/distance'], subscribing: [] },
      ],
      topics: [
        { name: '/motors/main/cmd_vel', type: 'geometry_msgs/msg/Twist' },
        { name: '/sensors/front/distance', type: 'std_msgs/msg/Float32' },
      ],
    });
  });

  it('hides rosbridge, rosapi, the KaiRos helper nodes and hidden CLI nodes', async () => {
    const client = clientWithGraph({
      '/rosbridge_websocket': { publishing: ['/client_count'], subscribing: ['/sensors/front/distance'] },
      '/rosapi': { publishing: [], subscribing: [] },
      '/device_manager': { publishing: ['/rosout'], subscribing: [] },
      '/graph_inspector': { publishing: ['/rosout'], subscribing: [] },
      '/_ros2cli_daemon_0': { publishing: [], subscribing: ['/sensors/front/distance'] },
      '/sensors/front': { publishing: ['/sensors/front/distance'], subscribing: [] },
    });

    const graph = await fetchRosGraph(client);

    expect(graph.nodes.map((n) => n.name)).toEqual(['/sensors/front']);
    expect(graph.topics.map((t) => t.name)).toEqual(['/sensors/front/distance']);
  });
});
