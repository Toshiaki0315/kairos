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

function renderCard(client: FakeRosClient, inputs: { name: string; type: string }[] = []) {
  render(
    <SafetyControllerCard
      client={client}
      connected
      running
      inputs={inputs}
      onKill={vi.fn()}
      onStart={vi.fn()}
      onError={vi.fn()}
    />,
  );
}

const FLOAT32 = 'std_msgs/msg/Float32';
const RANGE = 'sensor_msgs/msg/Range';
const rangeMessage = (range: number | null) => ({
  header: { stamp: { sec: 0, nanosec: 0 }, frame_id: 'sonar_ultrasonic' },
  radiation_type: 0,
  field_of_view: 0.26,
  min_range: 0.02,
  max_range: 4,
  range,
});
const row = (topic: string) => screen.getByRole('listitem', { name: topic });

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

  it('lists the sensors it reads, each in its own unit and in cm, and marks the nearest', () => {
    const client = new FakeRosClient();
    renderCard(client, [
      { name: '/sensors/front/distance', type: FLOAT32 },
      { name: '/my_sonar', type: RANGE },
    ]);
    expect(row('/sensors/front/distance')).toHaveTextContent('Float32');
    expect(row('/sensors/front/distance')).toHaveTextContent('—');

    act(() => {
      client.emit('/sensors/front/distance', { data: 35 });
      client.emit('/my_sonar', rangeMessage(0.15));
    });

    expect(row('/sensors/front/distance')).toHaveTextContent('35.0 cm');
    expect(row('/sensors/front/distance')).not.toHaveTextContent('最も近い');
    expect(row('/my_sonar')).toHaveTextContent('Range');
    expect(row('/my_sonar')).toHaveTextContent('0.150 m → 15.0 cm');
    expect(row('/my_sonar')).toHaveTextContent('最も近い');
  });

  it('shows an ultrasonic sensor out of range as such, not as the nearest', () => {
    const client = new FakeRosClient();
    renderCard(client, [
      { name: '/sensors/front/distance', type: FLOAT32 },
      { name: '/my_sonar', type: RANGE },
    ]);

    act(() => {
      client.emit('/sensors/front/distance', { data: 80 });
      client.emit('/my_sonar', rangeMessage(null));
    });

    expect(row('/my_sonar')).toHaveTextContent('範囲外');
    expect(row('/my_sonar')).not.toHaveTextContent('最も近い');
    expect(row('/sensors/front/distance')).toHaveTextContent('最も近い');
  });

  it('says so when it reads no sensor, which stops every motor', () => {
    renderCard(new FakeRosClient());

    expect(screen.getByText(/読んでいるセンサーはありません/)).toBeInTheDocument();
  });
});
