// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FakeRosClient } from '../ros/testing/FakeRosClient';
import { MotorCard } from './MotorCard';

const TWIST = (x: number) => ({ linear: { x, y: 0, z: 0 }, angular: { x: 0, y: 0, z: 0 } });
const slider = () => screen.getByRole('slider', { name: 'DC モーター main の指令が途切れて止まるまでの時間' });
const card = () => screen.getByRole('region', { name: 'DC モーター main' });
const motion = () => within(card()).getByTestId('motor-motion');

const motorCard = (name: string) => screen.getByRole('region', { name: `DC モーター ${name}` });

function renderMotor(client: FakeRosClient, name: string, connected = true) {
  return render(<MotorCard client={client} name={name} connected={connected} onError={vi.fn()} onRemove={vi.fn()} />);
}

const renderCard = (client: FakeRosClient, connected = true) => renderMotor(client, 'main', connected);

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

  it('says so when the motor\'s cmd_timeout could not be read, as for its other parameters', async () => {
    const client = new FakeRosClient();
    client.getParameter.mockImplementation(async (_node: string, name: string) => {
      if (name === 'cmd_timeout') throw new Error('/motors/main/get_parameters failed: timeout');
      return undefined;
    });
    const onError = vi.fn();
    render(<MotorCard client={client} name="main" connected onError={onError} onRemove={vi.fn()} />);

    await waitFor(() => expect(onError).toHaveBeenCalledWith('/motors/main/get_parameters failed: timeout'));
    expect(slider()).toHaveValue('0.5');
  });

  it('cannot be changed while disconnected', () => {
    renderCard(new FakeRosClient(), false);
    expect(slider()).toBeDisabled();
  });
});

describe('MotorCard: the commands it receives', () => {
  it('shows the command each motor receives on its own topic', () => {
    const client = new FakeRosClient();
    renderMotor(client, 'left');
    renderMotor(client, 'right');

    act(() => client.emit('/motors/left/cmd_vel', TWIST(0.5)));

    expect(within(motorCard('left')).getByTestId('motor-speed')).toHaveTextContent('linear.x = 0.50');
    expect(within(motorCard('left')).getByTestId('motor-motion')).toHaveTextContent('前進');
    expect(within(motorCard('right')).getByTestId('motor-speed')).toHaveTextContent('linear.x = 0.00');
  });

  it('shows the speed each motor reports it really turns at', () => {
    const client = new FakeRosClient();
    renderMotor(client, 'left');
    renderMotor(client, 'right');
    expect(within(motorCard('left')).getByTestId('motor-actual-speed')).toHaveTextContent('実際の速度: —');

    act(() => client.emit('/motors/left/speed', { data: 0.3 }));

    expect(within(motorCard('left')).getByTestId('motor-actual-speed')).toHaveTextContent('実際の速度: 0.30');
    expect(within(motorCard('right')).getByTestId('motor-actual-speed')).toHaveTextContent('実際の速度: —');
  });

  it('follows the topic the motor was already remapped to', async () => {
    const client = new FakeRosClient();
    client.params.set('/motors/main:topic', '~/cmd_vel');

    renderCard(client);

    await waitFor(() => expect(client.getParameter).toHaveBeenCalledWith('/motors/main', 'topic'));
    expect(client.subscriberCount('/motors/main/cmd_vel')).toBe(1);
  });

  it('remaps the input topic of a motor', async () => {
    const client = new FakeRosClient();
    renderCard(client);
    fireEvent.click(screen.getByRole('button', { name: 'DC モーター main の結線を変更' }));

    fireEvent.change(screen.getByRole('textbox', { name: 'DC モーター main の入力トピック' }), {
      target: { value: '/custom/cmd' },
    });
    fireEvent.click(screen.getByRole('button', { name: '適用' }));

    await waitFor(() => expect(client.subscriberCount('/custom/cmd')).toBe(1));
    expect(client.setParameter).toHaveBeenCalledWith('/motors/main', 'topic', '/custom/cmd');
  });

  it('shows "no signal" when a motor stops receiving commands', () => {
    vi.useFakeTimers();
    try {
      const client = new FakeRosClient();
    renderCard(client);
      act(() => client.emit('/motors/main/cmd_vel', TWIST(0.5)));
      expect(within(motorCard('main')).getByTestId('motor-motion')).toHaveTextContent('前進');

      act(() => vi.advanceTimersByTime(600));

      expect(within(motorCard('main')).getByTestId('motor-motion')).toHaveTextContent('信号なし');
      expect(within(motorCard('main')).getByTestId('motor-speed')).toHaveTextContent('linear.x = 0.00');
    } finally {
      vi.useRealTimers();
    }
  });
});
