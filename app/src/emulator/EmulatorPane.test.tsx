// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { DeviceNames } from '../ros/devices';
import { FakeRosClient } from '../ros/testing/FakeRosClient';
import { EmulatorPane } from './EmulatorPane';

const TWIST = (x: number) => ({ linear: { x, y: 0, z: 0 }, angular: { x: 0, y: 0, z: 0 } });

function setup(options: { connected?: boolean; devices?: DeviceNames | null; client?: FakeRosClient } = {}) {
  const client = options.client ?? new FakeRosClient();
  const connected = options.connected ?? true;
  client.state = connected ? 'connected' : 'disconnected';
  client.services.set('/device_manager/add_device', () => ({ success: true, message: 'added' }));
  client.services.set('/device_manager/remove_device', () => ({ success: true, message: 'removed' }));
  const onDevicesChanged = vi.fn();
  const devices = options.devices === undefined ? { sensors: ['front'], motors: ['main'] } : options.devices;
  const utils = render(
    <EmulatorPane
      client={client}
      connectionState={client.state}
      devices={devices}
      onDevicesChanged={onDevicesChanged}
    />,
  );
  const update = (next: DeviceNames | null) =>
    utils.rerender(
      <EmulatorPane client={client} connectionState={client.state} devices={next} onDevicesChanged={onDevicesChanged} />,
    );
  return { client, onDevicesChanged, update, ...utils };
}

const slider = (name: string) => screen.getByRole('slider', { name: `距離センサー ${name}` });
const toggle = () => screen.getByRole('checkbox', { name: '安全制御' });
const motorCard = (name: string) => screen.getByRole('region', { name: `モーター ${name}` });

describe('EmulatorPane', () => {
  it('disables the controls while ROS is not connected', () => {
    setup({ connected: false });
    expect(slider('front')).toBeDisabled();
    expect(toggle()).toBeDisabled();
    expect(screen.getByRole('button', { name: '追加' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'センサー front を削除' })).toBeDisabled();
  });

  it('shows a card for every sensor and motor', () => {
    setup({ devices: { sensors: ['front', 'rear'], motors: ['left', 'right'] } });
    expect(slider('front')).toBeInTheDocument();
    expect(slider('rear')).toBeInTheDocument();
    expect(motorCard('left')).toBeInTheDocument();
    expect(motorCard('right')).toBeInTheDocument();
  });

  it('tells the user to wait while the device list is unknown', () => {
    setup({ devices: null });
    expect(screen.getByText(/デバイスを読み込んでいます/)).toBeInTheDocument();
  });

  it('loads the current parameters when connected', async () => {
    const client = new FakeRosClient();
    client.params.set('/sensors/front:distance', 30);
    client.params.set('safety_controller:enabled', false);

    setup({ client });

    await waitFor(() => expect(slider('front')).toHaveValue('30'));
    expect(toggle()).not.toBeChecked();
  });

  it('sets the distance parameter of the sensor whose slider moves', async () => {
    const { client } = setup({ devices: { sensors: ['front', 'rear'], motors: [] } });

    fireEvent.change(slider('rear'), { target: { value: '15' } });

    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith('/sensors/rear', 'distance', 15));
  });

  it('toggles the safety controller enabled parameter', async () => {
    const { client } = setup();
    await waitFor(() => expect(toggle()).toBeChecked());

    fireEvent.click(toggle());

    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith('safety_controller', 'enabled', false));
  });

  it('shows the distance each sensor publishes', () => {
    const { client } = setup({ devices: { sensors: ['front', 'rear'], motors: [] } });

    act(() => client.emit('/sensors/rear/distance', { data: 25 }));

    expect(screen.getByTestId('measured-distance-rear')).toHaveTextContent('25.0 cm');
    expect(screen.getByTestId('measured-distance-front')).toHaveTextContent('—');
  });

  it('shows the command each motor receives on its own topic', () => {
    const { client } = setup({ devices: { sensors: [], motors: ['left', 'right'] } });

    act(() => client.emit('/motors/left/cmd_vel', TWIST(0.5)));

    expect(within(motorCard('left')).getByTestId('motor-speed')).toHaveTextContent('linear.x = 0.50');
    expect(within(motorCard('left')).getByTestId('motor-motion')).toHaveTextContent('前進');
    expect(within(motorCard('right')).getByTestId('motor-speed')).toHaveTextContent('linear.x = 0.00');
  });

  it('adds a device through the device manager', async () => {
    const { client, onDevicesChanged } = setup();

    fireEvent.change(screen.getByRole('combobox', { name: '種類' }), { target: { value: 'motor' } });
    fireEvent.change(screen.getByRole('textbox', { name: '名前' }), { target: { value: 'left' } });
    fireEvent.click(screen.getByRole('button', { name: '追加' }));

    await waitFor(() => expect(onDevicesChanged).toHaveBeenCalled());
    expect(client.callService).toHaveBeenCalledWith(
      '/device_manager/add_device',
      'kairos_interfaces/srv/AddDevice',
      { kind: 'motor', name: 'left' },
    );
    expect(screen.getByRole('textbox', { name: '名前' })).toHaveValue('');
  });

  it('shows why a device could not be added', async () => {
    const { client, onDevicesChanged } = setup();
    client.services.set('/device_manager/add_device', () => ({ success: false, message: 'sensor "front" already exists' }));

    fireEvent.change(screen.getByRole('textbox', { name: '名前' }), { target: { value: 'front' } });
    fireEvent.click(screen.getByRole('button', { name: '追加' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('sensor "front" already exists');
    expect(onDevicesChanged).not.toHaveBeenCalled();
  });

  it('does not send an empty name', () => {
    const { client } = setup();

    fireEvent.click(screen.getByRole('button', { name: '追加' }));

    expect(client.callService).not.toHaveBeenCalled();
  });

  it('removes a device through the device manager', async () => {
    const { client, onDevicesChanged } = setup();

    fireEvent.click(screen.getByRole('button', { name: 'モーター main を削除' }));

    await waitFor(() => expect(onDevicesChanged).toHaveBeenCalled());
    expect(client.callService).toHaveBeenCalledWith(
      '/device_manager/remove_device',
      'kairos_interfaces/srv/RemoveDevice',
      { kind: 'motor', name: 'main' },
    );
  });

  it('shows an error when the node rejects a parameter', async () => {
    const { client } = setup();
    client.failSetParameterWith = 'out of range';

    fireEvent.change(slider('front'), { target: { value: '99' } });

    expect(await screen.findByRole('alert')).toHaveTextContent('out of range');
  });

  it('drops the subscriptions of removed devices and of everything on unmount', () => {
    const { client, update, unmount } = setup({ devices: { sensors: ['front', 'rear'], motors: ['main'] } });
    expect(client.subscriberCount('/sensors/rear/distance')).toBe(1);

    update({ sensors: ['front'], motors: ['main'] });
    expect(client.subscriberCount('/sensors/rear/distance')).toBe(0);
    expect(client.subscriberCount('/sensors/front/distance')).toBe(1);

    unmount();
    expect(client.subscriberCount('/sensors/front/distance')).toBe(0);
    expect(client.subscriberCount('/motors/main/cmd_vel')).toBe(0);
  });
});
