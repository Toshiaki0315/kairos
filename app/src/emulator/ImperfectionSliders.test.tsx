// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FakeRosClient } from '../ros/testing/FakeRosClient';
import { DiffDriveCard } from './DiffDriveCard';
import { LidarCard } from './LidarCard';
import { MotorCard } from './MotorCard';
import { UltrasonicCard } from './UltrasonicCard';

const shared = { name: 'a', connected: true, onError: vi.fn(), onRemove: vi.fn() };

const sensors: [string, string, (client: FakeRosClient) => ReactElement][] = [
  ['超音波距離センサー a', '/ultrasonics/a', (client) => <UltrasonicCard client={client} {...shared} />],
  ['LiDAR a', '/lidars/a', (client) => <LidarCard client={client} {...shared} />],
];

describe.each(sensors)('%s: what sets it apart from an ideal sensor', (device, node, card) => {
  const row = (label: string) => screen.getByRole('slider', { name: `${device} の${label}` }).closest('label')!;

  it('has no delay and no noise to start with', () => {
    render(card(new FakeRosClient()));

    expect(within(row('遅れ')).getByText('なし')).toBeInTheDocument();
    expect(within(row('ノイズ')).getByText('なし')).toBeInTheDocument();
  });

  it('shows the delay and the noise the node has', async () => {
    const client = new FakeRosClient();
    client.params.set(`${node}:delay`, 0.2);
    client.params.set(`${node}:noise`, 0.025);
    render(card(client));

    expect(await within(row('遅れ')).findByText('0.20 秒')).toBeInTheDocument();
    // In cm on the card, in m on the node.
    expect(await within(row('ノイズ')).findByText('±2.5 cm')).toBeInTheDocument();
  });

  it('sets them on the node', async () => {
    const client = new FakeRosClient();
    render(card(client));

    fireEvent.change(screen.getByRole('slider', { name: `${device} の遅れ` }), { target: { value: '0.15' } });
    fireEvent.change(screen.getByRole('slider', { name: `${device} のノイズ` }), { target: { value: '3' } });

    expect(within(row('遅れ')).getByText('0.15 秒')).toBeInTheDocument();
    expect(within(row('ノイズ')).getByText('±3.0 cm')).toBeInTheDocument();
    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith(node, 'delay', 0.15));
    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith(node, 'noise', 0.03));
  });
});

describe.each(sensors)('%s: the readings it loses', (device, node, card) => {
  const slider = (label: string) => screen.getByRole('slider', { name: `${device} の${label}` });
  const row = (label: string) => within(slider(label).closest('label')!);

  it('loses none to start with, and then there is nothing more to choose', () => {
    render(card(new FakeRosClient()));

    expect(row('欠測').getByText('なし')).toBeInTheDocument();
    expect(screen.queryByRole('slider', { name: `${device} の途切れる長さ` })).toBeNull();
    expect(screen.queryByRole('combobox', { name: `${device} の失われた値` })).toBeNull();
  });

  it('shows what the node has', async () => {
    const client = new FakeRosClient();
    client.params.set(`${node}:dropout`, 0.29);
    client.params.set(`${node}:dropout_duration`, 1.5);
    client.params.set(`${node}:dropout_reading`, 'clear');
    render(card(client));

    expect(await row('欠測').findByText('29%')).toBeInTheDocument();
    expect(await row('途切れる長さ').findByText('1.5 秒')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('combobox', { name: `${device} の失われた値` })).toHaveValue('clear'));
  });

  it('sets them on the node', async () => {
    const client = new FakeRosClient();
    render(card(client));

    fireEvent.change(slider('欠測'), { target: { value: '30' } });
    expect(row('欠測').getByText('30%')).toBeInTheDocument();
    expect(row('途切れる長さ').getByText('1 回分')).toBeInTheDocument();
    fireEvent.change(slider('途切れる長さ'), { target: { value: '0.5' } });
    fireEvent.change(screen.getByRole('combobox', { name: `${device} の失われた値` }), { target: { value: 'clear' } });

    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith(node, 'dropout', 0.3));
    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith(node, 'dropout_duration', 0.5));
    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith(node, 'dropout_reading', 'clear'));
  });
});

const movers: [string, string, (client: FakeRosClient) => ReactElement][] = [
  ['DC モーター a', '/motors/a', (client) => <MotorCard client={client} {...shared} />],
  ['差動二輪 a', '/diff_drives/a', (client) => <DiffDriveCard client={client} controllerOutputs={[]} {...shared} />],
];

describe.each(movers)('%s: how fast its speed may change', (device, node, card) => {
  const slider = () => screen.getByRole('slider', { name: `${device} の加速の限界` });
  const row = () => within(slider().closest('label')!);

  it('has no limit to start with', () => {
    render(card(new FakeRosClient()));

    expect(row().getByText('制限なし')).toBeInTheDocument();
  });

  it('shows the limit the node has, and sets another', async () => {
    const client = new FakeRosClient();
    client.params.set(`${node}:max_acceleration`, 0.5);
    render(card(client));
    expect(await row().findByText('0.5 m/s²')).toBeInTheDocument();

    fireEvent.change(slider(), { target: { value: '1.2' } });

    expect(row().getByText('1.2 m/s²')).toBeInTheDocument();
    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith(node, 'max_acceleration', 1.2));
  });
});

describe('MotorCard: the wheel', () => {
  const twist = (x: number) => ({ linear: { x, y: 0, z: 0 }, angular: { x: 0, y: 0, z: 0 } });
  const wheelSpeed = () => screen.getByTestId('motor-wheel').dataset.speed;

  afterEach(() => vi.useRealTimers());

  it('turns at the speed the motor really has, not at the one it was told', () => {
    const client = new FakeRosClient();
    render(<MotorCard client={client} {...shared} />);
    act(() => client.emit('/motors/a/cmd_vel', twist(0.5)));
    expect(wheelSpeed()).toBe('0.5');

    act(() => client.emit('/motors/a/speed', { data: 0.1 }));

    expect(wheelSpeed()).toBe('0.1');
  });

  it('does not go on turning when the motor is not heard any more', () => {
    vi.useFakeTimers();
    const client = new FakeRosClient();
    render(<MotorCard client={client} {...shared} />);
    act(() => client.emit('/motors/a/cmd_vel', twist(0.5)));
    act(() => client.emit('/motors/a/speed', { data: 0.5 }));

    act(() => vi.advanceTimersByTime(2000));

    expect(wheelSpeed()).toBe('0');
  });
});
