// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FakeRosClient } from '../ros/testing/FakeRosClient';
import { BldcMotorCard } from './BldcMotorCard';
import { renderCard } from './testing/renderCard';

const bldcCard = (name: string) => screen.getByRole('region', { name: `BLDC モーター ${name}` });

describe('BldcMotorCard', () => {
  it('commands a BLDC motor and shows the command next to the velocity it measures', async () => {
    const { client } = renderCard(BldcMotorCard, 'wheel');
    const card = within(bldcCard('wheel'));
    expect(card.getByTestId('bldc-command-wheel')).toHaveTextContent('—');
    expect(card.getByTestId('bldc-velocity-wheel')).toHaveTextContent('—');
    expect(card.getByText('/bldc_motors/wheel/command')).toBeInTheDocument();
    expect(card.getByText('/bldc_motors/wheel/joint_states')).toBeInTheDocument();

    fireEvent.change(card.getByRole('slider', { name: 'BLDC モーター wheel の指令' }), { target: { value: '40' } });
    expect(client.published.at(-1)).toEqual({
      topic: '/bldc_motors/wheel/command',
      messageType: 'std_msgs/msg/Float64',
      message: { data: 40 },
    });

    fireEvent.change(card.getByRole('slider', { name: 'BLDC モーター wheel の加速の上限' }), { target: { value: '100' } });
    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith('/bldc_motors/wheel', 'max_acceleration', 100));

    // The command arrives at once; the motor is still on its way.
    act(() => client.emit('/bldc_motors/wheel/command', { data: 40 }));
    act(() =>
      client.emit('/bldc_motors/wheel/joint_states', {
        header: { stamp: { sec: 1, nanosec: 0 }, frame_id: '' },
        name: ['wheel_joint'],
        position: [4 * Math.PI],
        velocity: [10],
        effort: [],
      }),
    );
    expect(card.getByTestId('bldc-command-wheel')).toHaveTextContent('40.00 rad/s（382 rpm）');
    expect(card.getByTestId('bldc-velocity-wheel')).toHaveTextContent('10.00 rad/s（95 rpm）');
    expect(card.getByTestId('bldc-gap-wheel')).toHaveTextContent('指令まであと 30.00 rad/s');
    expect(card.getByTestId('bldc-position-wheel')).toHaveTextContent('12.57 rad（2.00 回転）・関節 wheel_joint');
    expect(card.getByRole('img', { name: 'BLDC モーター wheel の指令と実際の速さ' })).toBeInTheDocument();

    act(() =>
      client.emit('/bldc_motors/wheel/joint_states', {
        header: { stamp: { sec: 2, nanosec: 0 }, frame_id: '' },
        name: ['wheel_joint'],
        position: [30],
        velocity: [40],
        effort: [],
      }),
    );
    expect(card.getByTestId('bldc-gap-wheel')).toHaveTextContent('指令どおり');

    fireEvent.click(card.getByRole('button', { name: 'BLDC モーター wheel を止める' }));
    expect(client.published.at(-1)).toMatchObject({ message: { data: 0 } });
    expect(card.getByRole('slider', { name: 'BLDC モーター wheel の指令' })).toHaveValue('0');
  });

  it('sends BLDC motor commands on the topic it was rewired to', async () => {
    const client = new FakeRosClient();
    client.params.set('/bldc_motors/wheel:topic', '/my_command');
    client.params.set('/bldc_motors/wheel:max_acceleration', 250);
    renderCard(BldcMotorCard, 'wheel', { client });
    const card = within(bldcCard('wheel'));
    await waitFor(() => expect(card.getByText('/my_command')).toBeInTheDocument());
    // The card shows the new topic a moment before it sends there.
    await waitFor(() => expect(client.openPublishers).toContain('/my_command'));
    await waitFor(() => expect(card.getByRole('slider', { name: 'BLDC モーター wheel の加速の上限' })).toHaveValue('250'));

    fireEvent.change(card.getByRole('slider', { name: 'BLDC モーター wheel の指令' }), { target: { value: '-20' } });
    expect(client.published.at(-1)).toEqual({ topic: '/my_command', messageType: 'std_msgs/msg/Float64', message: { data: -20 } });
  });
});
