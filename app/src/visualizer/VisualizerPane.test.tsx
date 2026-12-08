// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeAll, describe, expect, it } from 'vitest';
import { FakeRosClient } from '../ros/testing/FakeRosClient';
import { mockReactFlow } from '../test/reactFlowMocks';
import { VisualizerPane } from './VisualizerPane';

beforeAll(() => mockReactFlow());

function setup() {
  const client = new FakeRosClient();
  client.state = 'connected';
  const utils = render(<VisualizerPane client={client} />);
  return { client, ...utils };
}

describe('VisualizerPane', () => {
  it('draws the ROS nodes and topics as a graph', () => {
    setup();
    for (const label of [
      '/virtual_distance_sensor',
      '/sensor/distance',
      '/safety_controller',
      '/cmd_vel',
      '/virtual_motor',
    ]) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
  });

  it('starts with an empty inspector', () => {
    setup();
    expect(screen.getByText(/クリック/)).toBeInTheDocument();
  });

  it('shows the latest payload of a topic after clicking its node', () => {
    const { client } = setup();
    act(() => {
      client.emit('/sensor/distance', { data: 12 });
      client.emit('/sensor/distance', { data: 34 });
    });

    fireEvent.click(screen.getByText('/sensor/distance'));

    expect(screen.getByRole('heading', { name: '/sensor/distance' })).toBeInTheDocument();
    expect(screen.getByTestId('topic-payload').textContent).toBe(JSON.stringify({ data: 34 }, null, 2));
    expect(screen.getByTestId('topic-count')).toHaveTextContent('2');
  });

  it('updates the inspector when new messages arrive on the selected topic', () => {
    const { client } = setup();
    fireEvent.click(screen.getByText('/cmd_vel'));
    expect(screen.getByTestId('topic-payload')).toHaveTextContent('未受信');

    act(() => client.emit('/cmd_vel', { linear: { x: 0.5, y: 0, z: 0 }, angular: { x: 0, y: 0, z: 0 } }));

    expect(screen.getByTestId('topic-payload')).toHaveTextContent('"x": 0.5');
  });

  it('keeps drawing the selected topic while messages keep arriving', async () => {
    const { client, container } = setup();
    const edgeCount = () => container.querySelectorAll('.react-flow__edge').length;
    const topicNode = () => container.querySelector<HTMLElement>('.react-flow__node[data-id="topic_sensor_distance"]')!;
    await waitFor(() => expect(edgeCount()).toBe(4));

    fireEvent.click(screen.getByText('/sensor/distance'));
    await act(() => new Promise((r) => setTimeout(r, 20)));
    for (let i = 0; i < 3; i++) {
      await act(async () => {
        client.emit('/sensor/distance', { data: i });
        await new Promise((r) => setTimeout(r, 20));
      });
    }

    expect(topicNode().style.visibility).toBe('visible');
    expect(edgeCount()).toBe(4);
  });

  it('unsubscribes from topics when unmounted', () => {
    const { client, unmount } = setup();
    expect(client.subscriberCount('/sensor/distance')).toBe(1);
    expect(client.subscriberCount('/cmd_vel')).toBe(1);

    unmount();

    expect(client.subscriberCount('/sensor/distance')).toBe(0);
    expect(client.subscriberCount('/cmd_vel')).toBe(0);
  });
});
