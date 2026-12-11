// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FakeRosClient } from '../ros/testing/FakeRosClient';
import { MotorCard } from './MotorCard';

const TWIST = (x: number) => ({ linear: { x, y: 0, z: 0 }, angular: { x: 0, y: 0, z: 0 } });
const slider = () => screen.getByRole('slider', { name: 'DC モーター main の指令が途切れて止まるまでの時間' });
const card = () => screen.getByRole('region', { name: 'DC モーター main' });
const motion = () => within(card()).getByTestId('motor-motion');

function renderCard(client: FakeRosClient, connected = true) {
  return render(<MotorCard client={client} name="main" connected={connected} onError={vi.fn()} onRemove={vi.fn()} />);
}

/** Lets the card read the motor's cmd_timeout while fake timers run. */
const settle = () => act(async () => {});

describe('MotorCard: how long the motor goes on without commands', () => {
  afterEach(() => vi.useRealTimers());

  it('shows the motor\'s cmd_timeout, 0.5 s until it has been read', async () => {
    const client = new FakeRosClient();
    client.params.set('/motors/main:cmd_timeout', 2);
    renderCard(client);
    expect(within(card()).getByText('0.5 秒')).toBeInTheDocument();

    await waitFor(() => expect(slider()).toHaveValue('2'));
    expect(within(card()).getByText('2.0 秒')).toBeInTheDocument();
    expect(client.getParameter).toHaveBeenCalledWith('/motors/main', 'cmd_timeout');
  });

  it('changes cmd_timeout on the motor', async () => {
    const client = new FakeRosClient();
    renderCard(client);

    fireEvent.change(slider(), { target: { value: '1.5' } });

    expect(within(card()).getByText('1.5 秒')).toBeInTheDocument();
    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith('/motors/main', 'cmd_timeout', 1.5));
  });

  it('says 止まらない for 0, and then keeps showing the last command', async () => {
    vi.useFakeTimers();
    const client = new FakeRosClient();
    client.params.set('/motors/main:cmd_timeout', 0);
    renderCard(client);
    await settle();
    expect(within(card()).getByText('止まらない')).toBeInTheDocument();

    act(() => client.emit('/motors/main/cmd_vel', TWIST(0.3)));
    act(() => vi.advanceTimersByTime(10_000));

    expect(motion()).toHaveTextContent('前進');
  });

  it('shows "no signal" after the motor\'s own cmd_timeout, as the motor stops then', async () => {
    vi.useFakeTimers();
    const client = new FakeRosClient();
    client.params.set('/motors/main:cmd_timeout', 2);
    renderCard(client);
    await settle();

    act(() => client.emit('/motors/main/cmd_vel', TWIST(0.3)));
    act(() => vi.advanceTimersByTime(1_000));
    expect(motion()).toHaveTextContent('前進');

    act(() => vi.advanceTimersByTime(1_200));
    expect(motion()).toHaveTextContent('信号なし');
  });

  it('keeps the slider as set while the motor was still being asked for its own', async () => {
    const client = new FakeRosClient();
    client.params.set('/motors/main:cmd_timeout', 2);
    let answer: (value: number) => void = () => {};
    client.getParameter.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    renderCard(client);

    fireEvent.change(slider(), { target: { value: '3' } });
    await act(async () => answer(2));

    expect(slider()).toHaveValue('3');
  });

  it('cannot be changed while disconnected', () => {
    renderCard(new FakeRosClient(), false);
    expect(slider()).toBeDisabled();
  });
});
