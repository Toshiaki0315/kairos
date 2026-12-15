// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FakeRosClient } from '../ros/testing/FakeRosClient';
import { StepperCard } from './StepperCard';
import { renderCard } from './testing/renderCard';

const stepperCard = (name: string) => screen.getByRole('region', { name: `ステッピングモーター ${name}` });

describe('StepperCard', () => {
  it('sends steps to a stepper motor and shows the angle it has counted to', async () => {
    const { client } = renderCard(StepperCard, 'table');
    const card = within(stepperCard('table'));
    expect(card.getByTestId('stepper-position-table')).toHaveTextContent('—');
    expect(card.getByText('/steppers/table/steps')).toBeInTheDocument();
    expect(card.getByText('/steppers/table/joint_states')).toBeInTheDocument();

    fireEvent.click(card.getByRole('button', { name: 'ステッピングモーター table に +50 ステップ送る' }));
    fireEvent.click(card.getByRole('button', { name: 'ステッピングモーター table に -1 ステップ送る' }));
    expect(client.published).toEqual([
      { topic: '/steppers/table/steps', messageType: 'std_msgs/msg/Int32', message: { data: 50 } },
      { topic: '/steppers/table/steps', messageType: 'std_msgs/msg/Int32', message: { data: -1 } },
    ]);

    fireEvent.change(card.getByRole('slider', { name: 'ステッピングモーター table の速さ' }), { target: { value: '400' } });
    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith('/steppers/table', 'step_rate', 400));
    expect(card.getByText('速さ（ステップ/秒）').parentElement).toHaveTextContent('400');

    // Halfway through a quarter turn: 25 steps of 1.8° counted, stepping at 100 steps/s.
    act(() =>
      client.emit('/steppers/table/joint_states', {
        header: { stamp: { sec: 1, nanosec: 0 }, frame_id: '' },
        name: ['table_joint'],
        position: [Math.PI / 4],
        velocity: [Math.PI],
        effort: [],
      }),
    );
    expect(card.getByTestId('stepper-position-table')).toHaveTextContent('45.0°（0.7854 rad）＝ 25 ステップ');
    expect(card.getByTestId('stepper-velocity-table')).toHaveTextContent('3.14 rad/s（180.0°/s）');
    expect(card.getByTestId('stepper-velocity-table')).toHaveTextContent('table_joint');
    expect(card.getByRole('img', { name: 'ステッピングモーター table の角度' })).toBeInTheDocument();
  });

  it('sends steps on the topic a stepper motor was rewired to', async () => {
    const client = new FakeRosClient();
    client.params.set('/steppers/table:topic', '/my_steps');
    renderCard(StepperCard, 'table', { client });
    const card = within(stepperCard('table'));
    await waitFor(() => expect(card.getByText('/my_steps')).toBeInTheDocument());
    // The card shows the new topic a moment before it sends there.
    await waitFor(() => expect(client.openPublishers).toContain('/my_steps'));

    fireEvent.click(card.getByRole('button', { name: 'ステッピングモーター table に +200 ステップ送る' }));
    expect(client.published.at(-1)).toEqual({ topic: '/my_steps', messageType: 'std_msgs/msg/Int32', message: { data: 200 } });
  });

  it('starts a stepper motor speed slider from the rate the node already has', async () => {
    const client = new FakeRosClient();
    client.params.set('/steppers/table:step_rate', 250);
    renderCard(StepperCard, 'table', { client });

    await waitFor(() => expect(screen.getByRole('slider', { name: 'ステッピングモーター table の速さ' })).toHaveValue('250'));
  });
});
