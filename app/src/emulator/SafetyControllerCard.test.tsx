// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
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
  const onError = vi.fn();
  render(
    <SafetyControllerCard
      client={client}
      connected
      running
      inputs={inputs}
      onKill={vi.fn()}
      onStart={vi.fn()}
      onError={onError}
    />,
  );
  return { onError };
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
const toggle = () => screen.getByRole('checkbox', { name: '安全制御' });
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

  it('toggles the safety controller enabled parameter', async () => {
    const client = new FakeRosClient();
    renderCard(client);
    await waitFor(() => expect(toggle()).toBeChecked());

    fireEvent.click(toggle());

    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith('safety_controller', 'enabled', false));
  });

  it('changes the stop threshold of the safety controller', async () => {
    const client = new FakeRosClient();
    renderCard(client);
    client.params.set('safety_controller:threshold', 20);
    const threshold = await screen.findByRole('slider', { name: 'しきい値' });

    fireEvent.change(threshold, { target: { value: '35' } });

    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith('safety_controller', 'threshold', 35));
    expect(screen.getByText(/35 cm 以下で全モーター停止/)).toBeInTheDocument();
  });

  it('wires extra topics into the safety controller', async () => {
    const client = new FakeRosClient();
    renderCard(client);
    fireEvent.click(screen.getByRole('button', { name: '安全制御の結線を変更' }));
    // The form opens once the topics wired now have been read.
    await waitFor(() => expect(screen.getByRole('textbox', { name: '追加の入力トピック' })).toBeEnabled());

    fireEvent.change(screen.getByRole('textbox', { name: '追加の入力トピック' }), {
      target: { value: '/my_custom_distance, /other ' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: '追加の出力トピック' }), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: '結線を適用' }));

    await waitFor(() =>
      expect(client.setParameter).toHaveBeenCalledWith('safety_controller', 'extra_sensor_topics', [
        '/my_custom_distance',
        '/other',
      ]),
    );
    expect(client.setParameter).toHaveBeenCalledWith('safety_controller', 'extra_motor_topics', []);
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

  it('does not offer the wiring for editing when it could not be read', async () => {
    // A failed read used to look like two empty lists, and applying then cleared the real ones.
    const client = new FakeRosClient();
    client.getParameter.mockImplementation(async (_node: string, name: string) => {
      if (name === 'extra_motor_topics') throw new Error('/safety_controller/get_parameters failed: timeout');
      return name === 'extra_sensor_topics' ? ['/my_distance'] : undefined;
    });
    const { onError } = renderCard(client);

    fireEvent.click(screen.getByRole('button', { name: '安全制御の結線を変更' }));

    await waitFor(() =>
      expect(onError).toHaveBeenCalledWith('結線を読み込めません: /safety_controller/get_parameters failed: timeout'),
    );
    expect(screen.queryByRole('button', { name: '結線を適用' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '安全制御の結線を変更' })).toBeInTheDocument();
    expect(client.setParameter).not.toHaveBeenCalled();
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

  it('shows a reading older than the controller uses as old, and leaves it out of the nearest', async () => {
    vi.useFakeTimers();
    try {
      const client = new FakeRosClient();
      renderCard(client, [
        { name: '/sensors/front/distance', type: FLOAT32 },
        { name: '/my_sonar', type: RANGE },
      ]);
      act(() => {
        client.emit('/sensors/front/distance', { data: 80 });
        client.emit('/my_sonar', rangeMessage(0.15));
      });
      expect(row('/my_sonar')).toHaveTextContent('最も近い');

      // The sonar went quiet; the distance sensor keeps sending. The controller drops a reading
      // after sensor_timeout, 1 s by default.
      for (let i = 0; i < 6; i++) {
        await act(async () => {
          await vi.advanceTimersByTimeAsync(250);
          client.emit('/sensors/front/distance', { data: 80 });
        });
      }

      expect(row('/my_sonar')).toHaveTextContent('0.150 m → 15.0 cm');
      expect(row('/my_sonar')).toHaveTextContent('1.5 秒前');
      expect(row('/my_sonar')).toHaveTextContent('古い（使っていない）');
      expect(row('/sensors/front/distance')).toHaveTextContent('いま');
      expect(row('/my_sonar')).not.toHaveTextContent('最も近い');
      expect(row('/sensors/front/distance')).not.toHaveTextContent('古い');
      expect(row('/sensors/front/distance')).toHaveTextContent('最も近い');

      // A new reading makes it count again.
      act(() => client.emit('/my_sonar', rangeMessage(0.15)));
      expect(row('/my_sonar')).not.toHaveTextContent('古い');
      expect(row('/my_sonar')).toHaveTextContent('最も近い');
    } finally {
      vi.useRealTimers();
    }
  });

  it('says how long ago each reading arrived, as いま while it keeps coming', async () => {
    vi.useFakeTimers();
    try {
      const client = new FakeRosClient();
      renderCard(client, [{ name: '/sensors/front/distance', type: FLOAT32 }]);
      expect(row('/sensors/front/distance')).not.toHaveTextContent('秒前');

      act(() => client.emit('/sensors/front/distance', { data: 80 }));
      expect(row('/sensors/front/distance')).toHaveTextContent('いま');

      await act(async () => {
        await vi.advanceTimersByTimeAsync(750);
      });
      expect(row('/sensors/front/distance')).toHaveTextContent('0.8 秒前');
      expect(row('/sensors/front/distance')).not.toHaveTextContent('古い');

      await act(async () => {
        await vi.advanceTimersByTimeAsync(2_000);
      });
      expect(row('/sensors/front/distance')).toHaveTextContent('2.8 秒前');
      expect(row('/sensors/front/distance')).toHaveTextContent('古い（使っていない）');
    } finally {
      vi.useRealTimers();
    }
  });

  it('goes by the sensor_timeout the controller has', async () => {
    vi.useFakeTimers();
    try {
      const client = new FakeRosClient();
      client.params.set('safety_controller:sensor_timeout', 3);
      renderCard(client, [{ name: '/my_sonar', type: RANGE }]);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
        client.emit('/my_sonar', rangeMessage(0.15));
      });

      await act(() => vi.advanceTimersByTimeAsync(2_000));
      expect(row('/my_sonar')).not.toHaveTextContent('古い');
      await act(() => vi.advanceTimersByTimeAsync(1_500));
      expect(row('/my_sonar')).toHaveTextContent('古い（使っていない）');
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows how long a reading counts and changes it on the controller', async () => {
    const client = new FakeRosClient();
    client.params.set('safety_controller:sensor_timeout', 3);
    renderCard(client);
    const slider = screen.getByLabelText('センサー値の有効時間');
    await waitFor(() => expect(slider).toHaveValue('3'));
    expect(screen.getByText('3.0 秒')).toBeInTheDocument();

    fireEvent.change(slider, { target: { value: '0.5' } });

    expect(screen.getByText('0.5 秒')).toBeInTheDocument();
    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith('safety_controller', 'sensor_timeout', 0.5));
  });

  it('keeps how long a reading counts as set while the controller was still being asked for its own', async () => {
    const client = new FakeRosClient();
    const reads = slowReads(client);
    renderCard(client);

    fireEvent.change(screen.getByLabelText('センサー値の有効時間'), { target: { value: '2.5' } });
    await reads.answer('sensor_timeout', 1);

    expect(screen.getByLabelText('センサー値の有効時間')).toHaveValue('2.5');
  });

  it('asks the controller to stop as soon as one sensor goes quiet, and puts the switch back if it cannot', async () => {
    const client = new FakeRosClient();
    renderCard(client);
    const box = screen.getByRole('checkbox', { name: '1 つでも途切れたら止める' });
    expect(box).not.toBeChecked();
    expect(screen.queryByText(/途切れたセンサーがある/)).not.toBeInTheDocument();

    fireEvent.click(box);
    expect(box).toBeChecked();
    expect(screen.getByText(/途切れたセンサーがある/)).toBeInTheDocument();
    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith('safety_controller', 'stop_on_silence', true));

    client.setParameter.mockRejectedValueOnce(new Error('gone'));
    fireEvent.click(box);
    await waitFor(() => expect(box).toBeChecked());
  });

  it('shows whether the controller stops for one quiet sensor, unless it was just changed here', async () => {
    const client = new FakeRosClient();
    const reads = slowReads(client);
    renderCard(client);
    await reads.answer('stop_on_silence', true);
    const box = screen.getByRole('checkbox', { name: '1 つでも途切れたら止める' });
    expect(box).toBeChecked();

    cleanup();
    renderCard(client);
    const other = screen.getByRole('checkbox', { name: '1 つでも途切れたら止める' });
    fireEvent.click(other);
    await reads.answer('stop_on_silence', false);
    expect(other).toBeChecked();
  });

  it('names the quiet sensors as what stops the motors, also those that never sent anything', async () => {
    vi.useFakeTimers();
    try {
      const client = new FakeRosClient();
      client.params.set('safety_controller:stop_on_silence', true);
      renderCard(client, [
        { name: '/ultrasonics/front/range', type: RANGE },
        { name: '/ultrasonics/rear/range', type: RANGE },
      ]);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
        client.emit('/ultrasonics/front/range', rangeMessage(1));
      });
      expect(row('/ultrasonics/front/range')).not.toHaveTextContent('止める');
      expect(row('/ultrasonics/rear/range')).toHaveTextContent('届いていない（止める）');

      await act(() => vi.advanceTimersByTimeAsync(1_500));
      expect(row('/ultrasonics/front/range')).toHaveTextContent('途切れている（止める）');
      expect(row('/ultrasonics/front/range')).not.toHaveTextContent('使っていない');
    } finally {
      vi.useRealTimers();
    }
  });
});
