// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { FakeRosClient } from '../ros/testing/FakeRosClient';
import { ServiceCaller } from './ServiceCaller';

const SERVICES = [
  { name: '/device_manager/add_device', type: 'kairos_interfaces/srv/AddDevice' },
  { name: '/device_manager/list_devices', type: 'kairos_interfaces/srv/ListDevices' },
];

function setup(options: { connected?: boolean } = {}) {
  const client = new FakeRosClient();
  render(<ServiceCaller client={client} connected={options.connected ?? true} services={SERVICES} />);
  return { client };
}

const serviceSelect = () => screen.getByRole('combobox', { name: 'サービス' });
const requestBox = () => screen.getByRole('textbox', { name: 'リクエスト (JSON)' });
const callButton = () => screen.getByRole('button', { name: '呼び出す' });
const log = () => within(screen.getByRole('list', { name: '呼び出しログ' })).queryAllByRole('listitem');
const pick = (name: string) => fireEvent.change(serviceSelect(), { target: { value: name } });

describe('ServiceCaller', () => {
  it('offers the services in the graph and shows the type of the one picked', () => {
    setup();
    const options = within(serviceSelect())
      .getAllByRole('option')
      .map((o) => (o as HTMLOptionElement).value);
    expect(options).toEqual(['', ...SERVICES.map((s) => s.name)]);
    expect(callButton()).toBeDisabled();

    pick('/device_manager/list_devices');

    expect(screen.getByText('kairos_interfaces/srv/ListDevices')).toBeInTheDocument();
    expect(requestBox()).toHaveValue('{}');
  });

  it('prefills a request for adding a device', () => {
    setup();
    pick('/device_manager/add_device');
    expect(JSON.parse((requestBox() as HTMLTextAreaElement).value)).toEqual({ kind: 'sensor', name: 'rear' });
  });

  it('calls the service with the JSON request and shows the response', async () => {
    const { client } = setup();
    client.services.set('/device_manager/add_device', () => ({ success: true, message: 'added sensor rear' }));
    pick('/device_manager/add_device');
    fireEvent.change(requestBox(), { target: { value: '{ "kind": "motor", "name": "left" }' } });

    fireEvent.click(callButton());

    expect(client.callService).toHaveBeenCalledWith('/device_manager/add_device', 'kairos_interfaces/srv/AddDevice', {
      kind: 'motor',
      name: 'left',
    });
    await waitFor(() => expect(screen.getByLabelText('レスポンス')).toHaveTextContent('"message": "added sensor rear"'));
    expect(log()[0]).toHaveTextContent('/device_manager/add_device → 成功');
  });

  it('shows why the call failed', async () => {
    setup();
    pick('/device_manager/list_devices');

    fireEvent.click(callButton());

    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('no handler in FakeRosClient'));
    expect(log()[0]).toHaveTextContent('/device_manager/list_devices → 失敗');
  });

  it('does not call with a request that is not a JSON object', () => {
    setup();
    pick('/device_manager/list_devices');
    fireEvent.change(requestBox(), { target: { value: '{ kind: ' } });

    expect(screen.getByRole('alert')).toHaveTextContent('JSON として読めません');
    expect(callButton()).toBeDisabled();
  });

  it('disables calling while ROS is not connected', () => {
    setup({ connected: false });
    pick('/device_manager/list_devices');
    expect(callButton()).toBeDisabled();
  });

  it('reports each call that was answered, refused or not, but none that failed', async () => {
    const client = new FakeRosClient();
    const onCalled = vi.fn();
    render(<ServiceCaller client={client} connected services={SERVICES} onCalled={onCalled} />);
    client.services.set('/device_manager/add_device', () => ({ success: false, message: 'already exists' }));

    pick('/device_manager/add_device');
    fireEvent.click(callButton());
    await waitFor(() => expect(onCalled).toHaveBeenCalledTimes(1));
    expect(onCalled).toHaveBeenCalledWith({
      service: '/device_manager/add_device',
      request: { kind: 'sensor', name: 'rear' },
      response: { success: false, message: 'already exists' },
    });

    pick('/device_manager/list_devices');
    fireEvent.click(callButton());
    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());
    expect(onCalled).toHaveBeenCalledTimes(1);
  });
});
