// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { FakeRosClient } from '../ros/testing/FakeRosClient';
import { LidarCard } from './LidarCard';
import { UltrasonicCard } from './UltrasonicCard';

const shared = { name: 'a', connected: true, onError: vi.fn(), onRemove: vi.fn() };
type Options = { bases?: string[]; worldRunning?: boolean };

const ultrasonic = (client: FakeRosClient, { bases = ['rover'], worldRunning = true }: Options = {}) => (
  <UltrasonicCard client={client} bases={bases} worldRunning={worldRunning} {...shared} />
);
const lidar = (client: FakeRosClient, { bases = ['rover'], worldRunning = true }: Options = {}) => (
  <LidarCard client={client} bases={bases} worldRunning={worldRunning} {...shared} />
);

const sensors: [string, string, string[], (client: FakeRosClient, options?: Options) => ReactElement][] = [
  ['超音波距離センサー a', '/ultrasonics/a', ['距離'], ultrasonic],
  ['LiDAR a', '/lidars/a', ['障害物の向き', '障害物までの距離'], lidar],
];

describe.each(sensors)('%s: the base it is on', (device, node, byHand, card) => {
  const mount = () => screen.getByRole('combobox', { name: `${device} を載せる先` });

  it('is on none to start with, and can be put on any diff drive', async () => {
    const client = new FakeRosClient();
    render(card(client, { bases: ['cart', 'rover'] }));
    expect(mount()).toHaveDisplayValue('なし');
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['なし', 'cart', 'rover']);

    fireEvent.change(mount(), { target: { value: 'rover' } });

    expect(mount()).toHaveDisplayValue('rover');
    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith(node, 'mount', 'rover'));
  });

  it('puts the obstacle out of reach of the sliders while it is on a base, and says why', async () => {
    const client = new FakeRosClient();
    client.params.set(`${node}:mount`, 'rover');
    render(card(client));

    await waitFor(() => expect(mount()).toHaveDisplayValue('rover'));
    for (const name of byHand) expect(screen.getByRole('slider', { name: `${device} の${name}` })).toBeDisabled();
    expect(screen.getByText(/rover の位置から、走行環境の壁と柱までを測っている/)).toBeInTheDocument();

    fireEvent.change(mount(), { target: { value: '' } });

    for (const name of byHand) expect(screen.getByRole('slider', { name: `${device} の${name}` })).toBeEnabled();
    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith(node, 'mount', ''));
  });

  it('says when there is nothing to see: no driving world, or no such base', async () => {
    const client = new FakeRosClient();
    client.params.set(`${node}:mount`, 'rover');
    const { rerender } = render(card(client, { worldRunning: false }));
    expect(await screen.findByText(/走行環境がないので、何も映らない/)).toBeInTheDocument();

    rerender(card(client, { bases: [] }));

    expect(mount()).toHaveDisplayValue('rover（ありません）');
    expect(screen.getByText(/rover がないので、何も送らない/)).toBeInTheDocument();
  });
});

describe('UltrasonicCard: which way it looks', () => {
  const angle = () => screen.queryByRole('slider', { name: '超音波距離センサー a の取り付ける向き' });

  it('can be turned on its base', async () => {
    const client = new FakeRosClient();
    client.params.set('/ultrasonics/a:mount', 'rover');
    client.params.set('/ultrasonics/a:mount_angle', 45);
    render(ultrasonic(client));
    await waitFor(() => expect(angle()).toHaveValue('45'));

    fireEvent.change(angle()!, { target: { value: '-90' } });

    expect(screen.getByText('-90°')).toBeInTheDocument();
    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith('/ultrasonics/a', 'mount_angle', -90));
  });

  it('has no such slider while it is on no base', () => {
    render(ultrasonic(new FakeRosClient()));

    expect(angle()).toBeNull();
  });
});
