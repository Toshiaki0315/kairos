import { describe, it, expect } from 'vitest';
import { FakeRosClient } from './testing/FakeRosClient';
import { fetchRosGraph, hasCompetingPublishers, nodeKind } from './rosGraph';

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
        { name: '/motors/main', kind: 'device', publishing: [], subscribing: ['/motors/main/cmd_vel'] },
        {
          name: '/safety_controller',
          kind: 'controller',
          publishing: ['/motors/main/cmd_vel'],
          subscribing: ['/sensors/front/distance'],
        },
        { name: '/sensors/front', kind: 'device', publishing: ['/sensors/front/distance'], subscribing: [] },
      ],
      topics: [
        { name: '/motors/main/cmd_vel', type: 'geometry_msgs/msg/Twist', publishers: 1 },
        { name: '/sensors/front/distance', type: 'std_msgs/msg/Float32', publishers: 1 },
      ],
      services: [],
      parameterNodes: [],
      actions: [],
      allNodes: ['/motors/main', '/safety_controller', '/sensors/front'],
      senders: { '/motors/main/cmd_vel': ['/safety_controller'], '/sensors/front/distance': ['/sensors/front'] },
    });
  });

  it('hides rosbridge while the GUI sends nothing, rosapi, the KaiRos helper nodes and hidden CLI nodes', async () => {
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
    // The timeline shows the infrastructure too, but not what ROS itself hides.
    expect(graph.allNodes).toEqual(['/device_manager', '/graph_inspector', '/rosapi', '/rosbridge_websocket', '/sensors/front']);
  });

  it('tells who sends on a topic also when that is a command line tool, which ROS hides', async () => {
    const client = clientWithGraph({
      '/_ros2cli_4711': { publishing: ['/diff_drives/rover/cmd_vel'], subscribing: [] },
      '/safety_controller': { publishing: ['/diff_drives/rover/cmd_vel', '/rosout'], subscribing: [] },
    });

    const graph = await fetchRosGraph(client);

    expect(graph.senders).toEqual({ '/diff_drives/rover/cmd_vel': ['/_ros2cli_4711', '/safety_controller'] });
    expect(graph.nodes.map((n) => n.name)).toEqual(['/safety_controller']);
  });

  it('hides the topics an action server uses behind the scenes', async () => {
    const client = clientWithGraph({
      '/servos/arm': {
        publishing: ['/servos/arm/move/_action/feedback', '/servos/arm/move/_action/status', '/servos/arm/position'],
        subscribing: ['/servos/arm/angle'],
      },
    });

    const graph = await fetchRosGraph(client);

    expect(graph.nodes[0].publishing).toEqual(['/servos/arm/position']);
    expect(graph.topics.map((t) => t.name)).toEqual(['/servos/arm/angle', '/servos/arm/position']);
  });

  it('shows rosbridge as the GUI injector, with only the topics it publishes', async () => {
    const client = clientWithGraph({
      '/rosbridge_websocket': {
        publishing: ['/client_count', '/connected_clients', '/motors/main/cmd_vel', '/rosout'],
        subscribing: ['/motors/main/cmd_vel', '/sensors/front/distance'],
      },
      '/safety_controller': { publishing: ['/motors/main/cmd_vel'], subscribing: [] },
      '/motors/main': { publishing: [], subscribing: ['/motors/main/cmd_vel'] },
    });

    const graph = await fetchRosGraph(client);

    expect(graph.nodes.find((n) => n.name === '/rosbridge_websocket')).toEqual({
      name: '/rosbridge_websocket',
      kind: 'gui',
      publishing: ['/motors/main/cmd_vel'],
      subscribing: [],
    });
    expect(graph.topics).toEqual([{ name: '/motors/main/cmd_vel', type: 'geometry_msgs/msg/Twist', publishers: 2 }]);
  });

  it('marks nodes KaiRos does not manage as external', async () => {
    const client = clientWithGraph({
      '/my_listener': { publishing: [], subscribing: ['/sensors/front/distance'] },
      '/sensors/front': { publishing: ['/sensors/front/distance'], subscribing: [] },
      '/switches/door': { publishing: ['/switches/door/pressed'], subscribing: [] },
      '/leds/desk': { publishing: [], subscribing: ['/leds/desk/on'] },
      '/thermometers/room': { publishing: ['/thermometers/room/temperature'], subscribing: [] },
      '/light_sensors/window': { publishing: ['/light_sensors/window/illuminance'], subscribing: [] },
      '/ultrasonics/front': { publishing: ['/ultrasonics/front/range'], subscribing: [] },
      '/imus/body': { publishing: ['/imus/body/data'], subscribing: [] },
      '/lidars/top': { publishing: ['/lidars/top/scan'], subscribing: [] },
      '/gps/roof': { publishing: ['/gps/roof/fix'], subscribing: [] },
      '/steppers/table': { publishing: ['/steppers/table/joint_states'], subscribing: ['/steppers/table/steps'] },
      '/bldc_motors/wheel': { publishing: ['/bldc_motors/wheel/joint_states'], subscribing: ['/bldc_motors/wheel/command'] },
      '/linear_actuators/lift': { publishing: ['/linear_actuators/lift/joint_states'], subscribing: ['/linear_actuators/lift/command'] },
      '/diff_drives/rover': { publishing: ['/diff_drives/rover/odom'], subscribing: ['/diff_drives/rover/cmd_vel'] },
      '/color_sensors/eye': { publishing: ['/color_sensors/eye/color'], subscribing: [] },
      '/converters/hot': { publishing: ['/converters/hot/output'], subscribing: ['/converters/hot/input'] },
      '/servos/arm': { publishing: [], subscribing: ['/servos/arm/angle'] },
      '/buzzers/alarm': { publishing: [], subscribing: ['/buzzers/alarm/on'] },
    });

    const graph = await fetchRosGraph(client);

    expect(graph.nodes.map((n) => [n.name, n.kind])).toEqual([
      ['/bldc_motors/wheel', 'device'],
      ['/buzzers/alarm', 'device'],
      ['/color_sensors/eye', 'device'],
      ['/converters/hot', 'device'],
      ['/diff_drives/rover', 'device'],
      ['/gps/roof', 'device'],
      ['/imus/body', 'device'],
      ['/leds/desk', 'device'],
      ['/lidars/top', 'device'],
      ['/light_sensors/window', 'device'],
      ['/linear_actuators/lift', 'device'],
      ['/my_listener', 'external'],
      ['/sensors/front', 'device'],
      ['/servos/arm', 'device'],
      ['/steppers/table', 'device'],
      ['/switches/door', 'device'],
      ['/thermometers/room', 'device'],
      ['/ultrasonics/front', 'device'],
    ]);
  });

  it('lists the services a learner can call, without parameter, type and infrastructure services', async () => {
    const client = new FakeRosClient();
    const srv = (name: string, type: string) => ({ name, type });
    client.services.set('/graph_inspector/get_graph', () => ({
      nodes: [],
      topics: [],
      services: [
        srv('/device_manager/add_device', 'kairos_interfaces/srv/AddDevice'),
        srv('/device_manager/describe_parameters', 'rcl_interfaces/srv/DescribeParameters'),
        srv('/device_manager/get_type_description', 'type_description_interfaces/srv/GetTypeDescription'),
        srv('/graph_inspector/get_graph', 'kairos_interfaces/srv/GetGraph'),
        srv('/my_node/reset', 'std_srvs/srv/Trigger'),
        srv('/rosapi/topics', 'rosapi_msgs/srv/Topics'),
        srv('/rosbridge_websocket/set_parameters', 'rcl_interfaces/srv/SetParameters'),
        srv('/sensors/front/set_parameters', 'rcl_interfaces/srv/SetParameters'),
        srv('/_ros2cli_daemon_0/list_parameters', 'rcl_interfaces/srv/ListParameters'),
      ],
    }));

    const graph = await fetchRosGraph(client);

    expect(graph.services).toEqual([
      srv('/device_manager/add_device', 'kairos_interfaces/srv/AddDevice'),
      srv('/graph_inspector/get_graph', 'kairos_interfaces/srv/GetGraph'),
      srv('/my_node/reset', 'std_srvs/srv/Trigger'),
    ]);
  });

  it('lists the actions, found by their send_goal services, and keeps those services out of the service list', async () => {
    const client = new FakeRosClient();
    client.services.set('/graph_inspector/get_graph', () => ({
      nodes: [],
      topics: [],
      services: [
        { name: '/servos/b/move/_action/send_goal', type: 'kairos_interfaces/action/MoveServo_SendGoal' },
        { name: '/servos/a/move/_action/send_goal', type: 'kairos_interfaces/action/MoveServo_SendGoal' },
        { name: '/servos/a/move/_action/get_result', type: 'kairos_interfaces/action/MoveServo_GetResult' },
        { name: '/servos/a/move/_action/cancel_goal', type: 'action_msgs/srv/CancelGoal' },
        { name: '/device_manager/add_device', type: 'kairos_interfaces/srv/AddDevice' },
      ],
    }));

    const graph = await fetchRosGraph(client);

    expect(graph.actions).toEqual([
      { name: '/servos/a/move', type: 'kairos_interfaces/action/MoveServo' },
      { name: '/servos/b/move', type: 'kairos_interfaces/action/MoveServo' },
    ]);
    expect(graph.services.map((s) => s.name)).toEqual(['/device_manager/add_device']);
  });

  it('lists the nodes whose parameters can be read, from their list_parameters services', async () => {
    const client = new FakeRosClient();
    const list = (node: string) => ({ name: `${node}/list_parameters`, type: 'rcl_interfaces/srv/ListParameters' });
    client.services.set('/graph_inspector/get_graph', () => ({
      nodes: [],
      topics: [],
      services: [
        list('/sensors/front'),
        list('/device_manager'),
        list('/safety_controller'),
        list('/rosapi'),
        list('/rosapi_params'),
        list('/rosbridge_websocket'),
        list('/_ros2cli_daemon_0'),
        { name: '/sensors/front/get_parameters', type: 'rcl_interfaces/srv/GetParameters' },
      ],
    }));

    const graph = await fetchRosGraph(client);

    expect(graph.parameterNodes).toEqual(['/device_manager', '/safety_controller', '/sensors/front']);
  });
});

describe('hasCompetingPublishers', () => {
  it('is true for a topic several nodes publish on', () => {
    expect(hasCompetingPublishers({ name: '/motors/main/cmd_vel', publishers: 2 })).toBe(true);
    expect(hasCompetingPublishers({ name: '/motors/main/cmd_vel', publishers: 1 })).toBe(false);
  });

  it('is false for /tf, which every node with a coordinate frame publishes on', () => {
    expect(hasCompetingPublishers({ name: '/tf', publishers: 3 })).toBe(false);
    expect(hasCompetingPublishers({ name: '/tf_static', publishers: 2 })).toBe(false);
  });
});

describe('nodeKind', () => {
  it('counts the world the diff drives run in among the devices', () => {
    expect(nodeKind('/world')).toBe('device');
    expect(nodeKind('/worlds/other')).toBe('external');
  });
});
