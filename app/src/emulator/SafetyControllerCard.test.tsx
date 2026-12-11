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

  it('lets the wiring be edited only once the topics wired now have been read', async () => {
    // Typed in before the read came back, the form used to drop what it read and clear the rest.
    const client = new FakeRosClient();
    const reads = slowReads(client);
    renderCard(client);
    fireEvent.click(screen.getByRole('button', { name: '安全制御の結線を変更' }));

    expect(screen.getByRole('textbox', { name: '追加の入力トピック' })).toBeDisabled();
    expect(screen.getByRole('textbox', { name: '追加の出力トピック' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '結線を適用' })).toBeDisabled();

    await reads.answer('extra_sensor_topics', []);
    await reads.answer('extra_motor_topics', ['/diff_drives/base/cmd_vel']);

    expect(screen.getByRole('textbox', { name: '追加の入力トピック' })).toBeEnabled();
    expect(screen.getByRole('textbox', { name: '追加の出力トピック' })).toHaveValue('/diff_drives/base/cmd_vel');
    expect(screen.getByRole('button', { name: '結線を適用' })).toBeEnabled();
  });

  it('says it drives the DC motors and the diff drives it finds', () => {
    renderCard(new FakeRosClient());

    expect(screen.getByText('/motors/*/cmd_vel')).toBeInTheDocument();
    expect(screen.getByText('/diff_drives/*/cmd_vel')).toBeInTheDocument();
  });

  it('says it reads the distance sensors and the ultrasonic sensors it finds', () => {
    renderCard(new FakeRosClient());

    expect(screen.getByText('/sensors/*/distance')).toBeInTheDocument();
    expect(screen.getByText('/ultrasonics/*/range')).toBeInTheDocument();
  });
});
