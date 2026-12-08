// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { EmulatorPane } from './EmulatorPane';
import { FakeRosClient } from '../ros/testing/FakeRosClient';

function setup(options: { connected?: boolean } = {}) {
  const client = new FakeRosClient();
  const connected = options.connected ?? true;
  client.state = connected ? 'connected' : 'disconnected';
  const utils = render(<EmulatorPane client={client} connectionState={client.state} />);
  return { client, ...utils };
}

const slider = () => screen.getByRole('slider', { name: '距離センサー' });
const toggle = () => screen.getByRole('checkbox', { name: '安全制御' });

describe('EmulatorPane', () => {
  it('disables the controls while ROS is not connected', () => {
    setup({ connected: false });
    expect(slider()).toBeDisabled();
    expect(toggle()).toBeDisabled();
  });

  it('loads the current parameters when connected', async () => {
    const client = new FakeRosClient();
    client.state = 'connected';
    client.params.set('virtual_distance_sensor:distance', 30);
    client.params.set('safety_controller:enabled', false);

    render(<EmulatorPane client={client} connectionState="connected" />);

    await waitFor(() => expect(slider()).toHaveValue('30'));
    expect(toggle()).not.toBeChecked();
  });

  it('sets the sensor distance parameter when the slider moves', async () => {
    const { client } = setup();

    fireEvent.change(slider(), { target: { value: '15' } });

    await waitFor(() =>
      expect(client.setParameter).toHaveBeenCalledWith('virtual_distance_sensor', 'distance', 15),
    );
  });

  it('toggles the safety controller enabled parameter', async () => {
    const { client } = setup();
    await waitFor(() => expect(toggle()).toBeChecked());

    fireEvent.click(toggle());

    await waitFor(() =>
      expect(client.setParameter).toHaveBeenCalledWith('safety_controller', 'enabled', false),
    );
  });

  it('shows the distance received on /sensor/distance', () => {
    const { client } = setup();

    act(() => client.emit('/sensor/distance', { data: 25 }));

    expect(screen.getByTestId('measured-distance')).toHaveTextContent('25.0 cm');
  });

  it('shows the motor command received on /cmd_vel', () => {
    const { client } = setup();

    act(() =>
      client.emit('/cmd_vel', { linear: { x: 0.5, y: 0, z: 0 }, angular: { x: 0, y: 0, z: 0 } }),
    );

    expect(screen.getByTestId('motor-speed')).toHaveTextContent('linear.x = 0.50');
    expect(screen.getByTestId('motor-motion')).toHaveTextContent('前進');
  });

  it('shows an error when the node rejects a parameter', async () => {
    const { client } = setup();
    client.failSetParameterWith = 'out of range';

    fireEvent.change(slider(), { target: { value: '99' } });

    expect(await screen.findByRole('alert')).toHaveTextContent('out of range');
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
