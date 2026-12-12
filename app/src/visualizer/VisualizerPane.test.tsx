// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeAll, describe, expect, it } from 'vitest';
import type { RosGraph } from '../ros/rosGraph';
import { FakeRosClient } from '../ros/testing/FakeRosClient';
import { mockReactFlow } from '../test/reactFlowMocks';
import { deviceGraph } from '../test/rosGraphFixtures';
import { VisualizerPane } from './VisualizerPane';

beforeAll(() => mockReactFlow());

const DISTANCE = '/sensors/front/distance';
const CMD_VEL = '/motors/main/cmd_vel';

function setup(graph: RosGraph | null = deviceGraph(['front'], ['main'])) {
  const client = new FakeRosClient();
  client.state = 'connected';
  const utils = render(<VisualizerPane client={client} graph={graph} />);
  const update = (next: RosGraph | null) => utils.rerender(<VisualizerPane client={client} graph={next} />);
  return { client, update, ...utils };
}

describe('VisualizerPane', () => {
  it('explains that the graph appears once ROS 2 is reachable', () => {
    setup(null);
    expect(screen.getByText(/接続すると/)).toBeInTheDocument();
  });

  it('draws the ROS nodes and topics of the graph', () => {
    setup();
    for (const label of ['/sensors/front', DISTANCE, '/safety_controller', CMD_VEL, '/motors/main']) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
  });

  it('has buttons to zoom the graph, show it at its real size and show all of it', () => {
    setup();
    for (const name of ['縮小', '拡大', '等倍', '全体表示']) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument();
    }
    expect(screen.getByLabelText('倍率')).toHaveTextContent(/^\d+%$/);
    // The zoom is not announced, and does not stand beside the result of a line drawn in the graph.
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('subscribes to every topic with its message type', () => {
    const { client } = setup();
    expect(client.subscriberCount(DISTANCE)).toBe(1);
    expect(client.subscriberCount(CMD_VEL)).toBe(1);
  });

  it('follows the graph when devices are added and removed', () => {
    const { client, update } = setup();

    update(deviceGraph(['front', 'rear'], ['main']));
    expect(screen.getByText('/sensors/rear')).toBeInTheDocument();
    expect(client.subscriberCount('/sensors/rear/distance')).toBe(1);
    expect(client.subscriberCount(DISTANCE)).toBe(1);

    update(deviceGraph(['rear'], ['main']));
    expect(screen.queryByText('/sensors/front')).not.toBeInTheDocument();
    expect(client.subscriberCount(DISTANCE)).toBe(0);
    expect(client.subscriberCount('/sensors/rear/distance')).toBe(1);
  });

  it('starts with an empty inspector', () => {
    setup();
    expect(screen.getByText(/クリック/)).toBeInTheDocument();
  });

  it('shows the latest payload of a topic after clicking its node', () => {
    const { client } = setup();
    act(() => {
      client.emit(DISTANCE, { data: 12 });
      client.emit(DISTANCE, { data: 34 });
    });

    fireEvent.click(screen.getByText(DISTANCE));

    expect(screen.getByRole('heading', { name: DISTANCE })).toBeInTheDocument();
    expect(screen.getByTestId('topic-payload').textContent).toBe(JSON.stringify({ data: 34 }, null, 2));
    expect(screen.getByTestId('topic-count')).toHaveTextContent('2');
  });

  it('charts the values that came before the topic was clicked, too', () => {
    const { client } = setup();
    act(() => {
      client.emit(DISTANCE, { data: 12 });
      client.emit(DISTANCE, { data: 34 });
    });

    fireEvent.click(screen.getByText(DISTANCE));

    const chart = screen.getByRole('figure', { name: `${DISTANCE} の data の推移` });
    expect(within(chart).getByTestId('chart-latest')).toHaveTextContent('34');
    expect(chart.querySelector('.value-line')!.getAttribute('d')).toMatch(/^M\S+ \S+ L\S+ \S+$/);
  });

  it('updates the inspector when new messages arrive on the selected topic', () => {
    const { client } = setup();
    fireEvent.click(screen.getByText(CMD_VEL));
    expect(screen.getByTestId('topic-payload')).toHaveTextContent('未受信');

    act(() => client.emit(CMD_VEL, { linear: { x: 0.5, y: 0, z: 0 }, angular: { x: 0, y: 0, z: 0 } }));

    expect(screen.getByTestId('topic-payload')).toHaveTextContent('"x": 0.5');
  });

  it('clears the inspector when the selected topic leaves the graph', () => {
    const { update } = setup();
    fireEvent.click(screen.getByText(DISTANCE));

    update(deviceGraph([], ['main']));

    expect(screen.queryByRole('heading', { name: DISTANCE })).not.toBeInTheDocument();
  });

  it('keeps drawing the selected topic while messages keep arriving', async () => {
    const { client, container } = setup();
    const edgeCount = () => container.querySelectorAll('.react-flow__edge').length;
    const topicNode = () => container.querySelector<HTMLElement>(`.react-flow__node[data-id="topic:${DISTANCE}"]`)!;
    await waitFor(() => expect(edgeCount()).toBe(4));

    fireEvent.click(screen.getByText(DISTANCE));
    await act(() => new Promise((r) => setTimeout(r, 20)));
    for (let i = 0; i < 3; i++) {
      await act(async () => {
        client.emit(DISTANCE, { data: i });
        await new Promise((r) => setTimeout(r, 20));
      });
    }

    expect(topicNode().style.visibility).toBe('visible');
    expect(edgeCount()).toBe(4);
  });

  it('unsubscribes from topics when unmounted', () => {
    const { client, unmount } = setup();

    unmount();

    expect(client.subscriberCount(DISTANCE)).toBe(0);
    expect(client.subscriberCount(CMD_VEL)).toBe(0);
  });

  it('labels the GUI injector and external nodes, and warns about a topic with two publishers', () => {
    const graph = deviceGraph(['front'], ['main']);
    graph.nodes.push(
      { name: '/rosbridge_websocket', kind: 'gui', publishing: [CMD_VEL], subscribing: [] },
      { name: '/my_listener', kind: 'external', publishing: [], subscribing: [DISTANCE] },
    );
    graph.topics.find((t) => t.name === CMD_VEL)!.publishers = 2;

    setup(graph);

    expect(screen.getByText('GUI 手動送信')).toBeInTheDocument();
    expect(screen.getByText('外部')).toBeInTheDocument();
    expect(screen.getByText('⚠ Publisher ×2')).toBeInTheDocument();
    expect(screen.getAllByText(/Publisher ×/)).toHaveLength(1);
  });

  it('passes the services and parameter nodes of the graph to the workbench', () => {
    setup({
      ...deviceGraph(['front'], ['main']),
      services: [{ name: '/device_manager/add_device', type: 'kairos_interfaces/srv/AddDevice' }],
      parameterNodes: ['/sensors/front'],
      actions: [],
      allNodes: [],
      senders: {},
    });

    fireEvent.click(screen.getByRole('tab', { name: 'サービス呼び出し' }));
    expect(screen.getByRole('option', { name: '/device_manager/add_device' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'パラメータ' }));
    expect(screen.getByRole('option', { name: '/sensors/front' })).toBeInTheDocument();
  });
});
