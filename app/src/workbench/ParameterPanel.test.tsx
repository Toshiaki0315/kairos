// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ParameterType, type RosParameterValue } from '../ros/parameters';
import { FakeRosClient } from '../ros/testing/FakeRosClient';
import { ParameterPanel } from './ParameterPanel';

const NODES = ['/safety_controller', '/sensors/front'];

const CONTROLLER_PARAMETERS: Record<string, RosParameterValue> = {
  enabled: { type: ParameterType.BOOL, bool_value: true },
  extra_sensor_topics: { type: ParameterType.STRING_ARRAY, string_array_value: [] },
  threshold: { type: ParameterType.DOUBLE, double_value: 20 },
  rate: { type: ParameterType.INTEGER, integer_value: 10 },
  label: { type: ParameterType.STRING, string_value: 'main' },
};

function setup(options: { connected?: boolean } = {}) {
  const client = new FakeRosClient();
  const parameters = { ...CONTROLLER_PARAMETERS };
  client.services.set('/safety_controller/list_parameters', () => ({
    result: { names: Object.keys(parameters), prefixes: [] },
  }));
  client.services.set('/safety_controller/get_parameters', (request) => ({
    values: (request.names as string[]).map((name) => parameters[name]),
  }));
  render(<ParameterPanel client={client} connected={options.connected ?? true} nodes={NODES} />);
  return { client, parameters };
}

const nodeSelect = () => screen.getByRole('combobox', { name: 'ノード' });
const row = (name: string) => screen.getByRole('row', { name: new RegExp(`^${name}\\b`) });
const pickController = async () => {
  fireEvent.change(nodeSelect(), { target: { value: '/safety_controller' } });
  await screen.findByRole('row', { name: /^threshold\b/ });
};

describe('ParameterPanel', () => {
  it('offers the nodes that have parameters', () => {
    setup();
    const options = within(nodeSelect())
      .getAllByRole('option')
      .map((o) => (o as HTMLOptionElement).value);
    expect(options).toEqual(['', ...NODES]);
  });

  it('lists the parameters of the picked node with their types and values', async () => {
    setup();
    await pickController();

    const names = screen.getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')[0].textContent);
    expect(names).toEqual(['enabled', 'extra_sensor_topics', 'label', 'rate', 'threshold']);
    expect(row('threshold')).toHaveTextContent('double');
    expect(within(row('threshold')).getByRole('textbox', { name: 'threshold' })).toHaveValue('20');
    expect(within(row('enabled')).getByRole('checkbox', { name: 'enabled' })).toBeChecked();
  });

  it('sets a double parameter and reports it', async () => {
    const { client } = setup();
    await pickController();

    fireEvent.change(screen.getByRole('textbox', { name: 'threshold' }), { target: { value: '35.5' } });
    fireEvent.click(screen.getByRole('button', { name: 'threshold を設定' }));

    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith('/safety_controller', 'threshold', 35.5));
    expect(await screen.findByRole('status')).toHaveTextContent('threshold を 35.5 に設定しました');
  });

  it('sets a string array with an element on each line, and a string as it is', async () => {
    const { client } = setup();
    await pickController();

    fireEvent.change(screen.getByRole('textbox', { name: 'extra_sensor_topics' }), {
      target: { value: '/a\n\n /b \n' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'extra_sensor_topics を設定' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'label' }), { target: { value: 'rear' } });
    fireEvent.click(screen.getByRole('button', { name: 'label を設定' }));

    await waitFor(() => expect(client.setParameter).toHaveBeenCalledTimes(2));
    expect(client.setParameter).toHaveBeenCalledWith('/safety_controller', 'extra_sensor_topics', ['/a', '/b']);
    expect(client.setParameter).toHaveBeenCalledWith('/safety_controller', 'label', 'rear');
  });

  it('keeps the commas inside an element, such as a pillar of the world', async () => {
    const { client, parameters } = setup();
    const pillars = ['1.5, 0.0, 0.25', '-2.0, 1.0, 0.1'];
    parameters.pillars = { type: ParameterType.STRING_ARRAY, string_array_value: pillars };
    await pickController();
    const field = screen.getByRole('textbox', { name: 'pillars' });
    expect(field).toHaveValue('1.5, 0.0, 0.25\n-2.0, 1.0, 0.1');

    // What is shown can be set again as it is.
    fireEvent.click(screen.getByRole('button', { name: 'pillars を設定' }));

    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith('/safety_controller', 'pillars', pillars));
    expect(await screen.findByRole('status')).toHaveTextContent(
      'pillars を "1.5, 0.0, 0.25", "-2.0, 1.0, 0.1" に設定しました',
    );
  });

  it('sets an empty string array from an empty field', async () => {
    const { client, parameters } = setup();
    parameters.pillars = { type: ParameterType.STRING_ARRAY, string_array_value: ['1, 0, 0.25'] };
    await pickController();

    fireEvent.change(screen.getByRole('textbox', { name: 'pillars' }), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'pillars を設定' }));

    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith('/safety_controller', 'pillars', []));
    expect(await screen.findByRole('status')).toHaveTextContent('pillars を （空） に設定しました');
  });

  it('switches a bool parameter right away', async () => {
    const { client } = setup();
    await pickController();

    fireEvent.click(screen.getByRole('checkbox', { name: 'enabled' }));

    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith('/safety_controller', 'enabled', false));
  });

  it('flips a bool checkbox at once and turns it back when the node rejects it', async () => {
    const { client } = setup();
    client.failSetParameterWith = 'Failed to set enabled: read-only';
    await pickController();
    const checkbox = screen.getByRole('checkbox', { name: 'enabled' });

    fireEvent.click(checkbox);

    expect(checkbox).not.toBeChecked();
    expect(await screen.findByRole('alert')).toHaveTextContent('read-only');
    expect(checkbox).toBeChecked();
  });

  it('leaves the node now shown alone when a change to the one before it fails', async () => {
    // The answer used to be applied by parameter name, to whichever node was on screen by then.
    const { client } = setup();
    client.services.set('/sensors/front/list_parameters', () => ({ result: { names: ['enabled'], prefixes: [] } }));
    client.services.set('/sensors/front/get_parameters', () => ({
      values: [{ type: ParameterType.BOOL, bool_value: false }],
    }));
    let refuse: (reason: Error) => void = () => {};
    client.setParameter.mockImplementation(() => new Promise<void>((_resolve, reject) => (refuse = reject)));
    await pickController();
    fireEvent.click(screen.getByRole('checkbox', { name: 'enabled' }));

    fireEvent.change(nodeSelect(), { target: { value: '/sensors/front' } });
    await waitFor(() => expect(screen.queryByRole('row', { name: /^threshold\b/ })).not.toBeInTheDocument());
    await screen.findByRole('row', { name: /^enabled\b/ });
    await act(async () => refuse(new Error('Failed to set enabled: read-only')));

    expect(screen.getByRole('checkbox', { name: 'enabled' })).not.toBeChecked();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows why the node rejected a value', async () => {
    const { client } = setup();
    client.failSetParameterWith = 'Failed to set threshold: threshold must be positive';
    await pickController();

    fireEvent.change(screen.getByRole('textbox', { name: 'threshold' }), { target: { value: '-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'threshold を設定' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('threshold must be positive');
  });

  it('does not send a double that is not a number', async () => {
    const { client } = setup();
    await pickController();

    fireEvent.change(screen.getByRole('textbox', { name: 'threshold' }), { target: { value: 'abc' } });
    fireEvent.click(screen.getByRole('button', { name: 'threshold を設定' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('threshold には数値を入力してください');
    expect(client.setParameter).not.toHaveBeenCalled();
  });

  it('shows types it cannot edit read-only', async () => {
    setup();
    await pickController();
    expect(within(row('rate')).queryByRole('textbox')).not.toBeInTheDocument();
    expect(row('rate')).toHaveTextContent('integer');
    expect(row('rate')).toHaveTextContent('10');
  });

  it('reloads the values from the node', async () => {
    const { parameters } = setup();
    await pickController();
    parameters.threshold = { type: ParameterType.DOUBLE, double_value: 42 };

    fireEvent.click(screen.getByRole('button', { name: '再読み込み' }));

    await waitFor(() => expect(screen.getByRole('textbox', { name: 'threshold' })).toHaveValue('42'));
  });

  it('shows why the parameters could not be read', async () => {
    setup();
    fireEvent.change(nodeSelect(), { target: { value: '/sensors/front' } });
    expect(await screen.findByRole('alert')).toHaveTextContent('no handler in FakeRosClient');
  });

  it('disables picking a node while ROS is not connected', () => {
    setup({ connected: false });
    expect(nodeSelect()).toBeDisabled();
  });
});
