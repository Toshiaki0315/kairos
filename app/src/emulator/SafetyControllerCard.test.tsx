// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { FakeRosClient } from '../ros/testing/FakeRosClient';
import type { ParameterValue } from '../ros/types';
import { SafetyControllerCard } from './SafetyControllerCard';

/** A client whose parameter reads wait until the test answers them. */
function slowReads(client: FakeRosClient) {
  const answers = new Map<string, (value: ParameterValue) => void>();
  client.getParameter.mockImplementation(
    (_node: string, name: string) =>
      new Promise<ParameterValue | undefined>((resolve) => {
        answers.set(name, resolve);
      }),
  );
  return {
    answer: async (name: string, value: ParameterValue) => {
      await act(async () => {
        answers.get(name)?.(value);
      });
    },
  };
}

function renderCard(client: FakeRosClient) {
  render(
    <SafetyControllerCard client={client} connected running onKill={vi.fn()} onStart={vi.fn()} onError={vi.fn()} />,
  );
}

describe('SafetyControllerCard', () => {
  it('shows the parameters the controller has', async () => {
    const client = new FakeRosClient();
    const reads = slowReads(client);
    renderCard(client);

    await reads.answer('threshold', 35);
    await reads.answer('enabled', false);

    expect(screen.getByLabelText('しきい値')).toHaveValue('35');
    expect(screen.getByRole('checkbox', { name: '安全制御' })).not.toBeChecked();
  });

  it('keeps a threshold set while the controller was still being asked for its own', async () => {
    const client = new FakeRosClient();
    const reads = slowReads(client);
    renderCard(client);

    fireEvent.change(screen.getByLabelText('しきい値'), { target: { value: '60' } });
    // The answer is what the controller had before the change.
    await reads.answer('threshold', 20);

    expect(screen.getByLabelText('しきい値')).toHaveValue('60');
    expect(client.setParameter).toHaveBeenCalledWith('safety_controller', 'threshold', 60);
  });

  it('keeps a switch flipped while the controller was still being asked for its own', async () => {
    const client = new FakeRosClient();
    const reads = slowReads(client);
    renderCard(client);

    fireEvent.click(screen.getByRole('checkbox', { name: '安全制御' }));
    await reads.answer('enabled', true);

    expect(screen.getByRole('checkbox', { name: '安全制御' })).not.toBeChecked();
  });
});
