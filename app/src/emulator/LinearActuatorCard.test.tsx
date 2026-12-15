// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FakeRosClient } from '../ros/testing/FakeRosClient';
import { LinearActuatorCard } from './LinearActuatorCard';
import { renderCard } from './testing/renderCard';

const actuatorCard = (name: string) => screen.getByRole('region', { name: `リニアアクチュエーター ${name}` });

describe('LinearActuatorCard', () => {
  it('slides a linear actuator rod and shows where it is and its frames', async () => {
    const { client } = renderCard(LinearActuatorCard, 'lift');
    const card = within(actuatorCard('lift'));
    expect(card.getByTestId('linear-command-lift')).toHaveTextContent('—');
    expect(card.getByTestId('linear-position-lift')).toHaveTextContent('—');
    expect(card.getByText('/linear_actuators/lift/command')).toBeInTheDocument();
    expect(card.getByText('/linear_actuators/lift/joint_states')).toBeInTheDocument();

    fireEvent.change(card.getByRole('slider', { name: 'リニアアクチュエーター lift の目標位置' }), { target: { value: '42' } });
    expect(client.published.at(-1)).toEqual({
      topic: '/linear_actuators/lift/command',
      messageType: 'std_msgs/msg/Float64',
      message: { data: 0.042 },
    });
    fireEvent.click(card.getByRole('button', { name: 'リニアアクチュエーター lift を伸ばしきる' }));
    expect(client.published.at(-1)).toMatchObject({ message: { data: 0.1 } });
    expect(card.getByRole('slider', { name: 'リニアアクチュエーター lift の目標位置' })).toHaveValue('100');
    fireEvent.click(card.getByRole('button', { name: 'リニアアクチュエーター lift を縮めきる' }));
    expect(client.published.at(-1)).toMatchObject({ message: { data: 0 } });

    fireEvent.change(card.getByRole('slider', { name: 'リニアアクチュエーター lift の速さ' }), { target: { value: '50' } });
    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith('/linear_actuators/lift', 'speed', 0.05));

    act(() => client.emit('/linear_actuators/lift/command', { data: 0.06 }));
    act(() =>
      client.emit('/linear_actuators/lift/joint_states', {
        header: { stamp: { sec: 1, nanosec: 0 }, frame_id: '' },
        name: ['lift_joint'],
        position: [0.025],
        velocity: [0.02],
        effort: [],
      }),
    );
    expect(card.getByTestId('linear-command-lift')).toHaveTextContent('60.0 mm（0.0600 m）');
    expect(card.getByTestId('linear-position-lift')).toHaveTextContent('25.0 mm（0.0250 m）');
    expect(card.getByTestId('linear-gap-lift')).toHaveTextContent('目標まであと 35.0 mm');
    expect(card.getByTestId('linear-velocity-lift')).toHaveTextContent('20.0 mm/s（0.0200 m/s）・直動の関節 lift_joint');
    expect(card.getByTestId('linear-frames-lift')).toHaveTextContent('base → lift_body → lift_rod（x = 25.0 mm）');
    expect(card.getByRole('img', { name: 'リニアアクチュエーター lift のロッド' })).toBeInTheDocument();

    act(() =>
      client.emit('/linear_actuators/lift/joint_states', {
        header: { stamp: { sec: 3, nanosec: 0 }, frame_id: '' },
        name: ['lift_joint'],
        position: [0.06],
        velocity: [0],
        effort: [],
      }),
    );
    expect(card.getByTestId('linear-gap-lift')).toHaveTextContent('目標どおり');
  });

  it('commands a linear actuator on the topic it was rewired to, from the speed the node has', async () => {
    const client = new FakeRosClient();
    client.params.set('/linear_actuators/lift:topic', '/my_position');
    client.params.set('/linear_actuators/lift:speed', 0.08);
    renderCard(LinearActuatorCard, 'lift', { client });
    const card = within(actuatorCard('lift'));
    await waitFor(() => expect(card.getByText('/my_position')).toBeInTheDocument());
    // The card shows the new topic a moment before it sends there.
    await waitFor(() => expect(client.openPublishers).toContain('/my_position'));
    await waitFor(() => expect(card.getByRole('slider', { name: 'リニアアクチュエーター lift の速さ' })).toHaveValue('80'));

    fireEvent.change(card.getByRole('slider', { name: 'リニアアクチュエーター lift の目標位置' }), { target: { value: '10' } });
    expect(client.published.at(-1)).toEqual({ topic: '/my_position', messageType: 'std_msgs/msg/Float64', message: { data: 0.01 } });
  });
});
