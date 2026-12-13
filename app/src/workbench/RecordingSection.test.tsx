// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { BagApi, IpcResult, Recording } from '../../electron/ipc';
import { FakeRosClient } from '../ros/testing/FakeRosClient';
import { serveGraph } from '../ros/testing/serveGraph';
import { noteText, parseNote } from './recording';
import { WorldPanel } from './WorldPanel';

const NODES = ['/diff_drives/rover', '/safety_controller', '/world'];
const RECORDING: Recording = {
  id: 'run-20261213-090503',
  seconds: 12.34,
  bytes: 34_000,
  topics: ['/diff_drives/rover/ground_truth', '/world/rover/clearance'],
  note: noteText({ conditions: [['停止距離', '20 cm']], pillars: [{ x: 1.2, y: 0.5, radius: 0.3 }] }),
};

function setup(initial: Recording[] = [RECORDING]) {
  let recordings = initial;
  let finish: ((result: IpcResult) => void) | null = null;
  let started: () => void = () => undefined;
  const running = () => new Promise<IpcResult>((resolve) => (finish = resolve));
  const bags = {
    list: vi.fn(async () => ({ ok: true as const, recordings })),
    record: vi.fn((_note: string) => running()),
    onStarted: vi.fn((listener: () => void) => {
      started = listener;
      return () => undefined;
    }),
    play: vi.fn((_id: string) => running()),
    stop: vi.fn(async () => finish?.({ ok: true })),
    remove: vi.fn(async (id: string): Promise<IpcResult> => {
      recordings = recordings.filter((one) => one.id !== id);
      return { ok: true };
    }),
  } satisfies BagApi;
  const client = new FakeRosClient();
  client.state = 'connected';
  serveGraph(client, { '/diff_drives/rover': [], '/safety_controller': ['/diff_drives/rover/cmd_vel'], '/world': [] });
  client.params.set('/world:pillars', ['1.5, 0.0, 0.25']);
  client.params.set('/safety_controller:threshold', 60);
  client.params.set('/safety_controller:sensor_timeout', 1);
  const panel = (nodes = NODES, connected = true) => <WorldPanel client={client} connected={connected} active nodes={nodes} bags={bags} />;
  const { rerender } = render(panel());
  return {
    bags,
    client,
    update: (nodes: string[], connected = true) => rerender(panel(nodes, connected)),
    setRecordings: (next: Recording[]) => (recordings = next),
    begin: () => act(() => started()),
    finish: (result: IpcResult = { ok: true }) => act(async () => finish?.(result)),
  };
}

const section = () => screen.getByRole('region', { name: '走行の記録' });
const button = (name: string | RegExp) => within(section()).getByRole('button', { name });
const row = () => within(section()).findByRole('row', { name: /12\/13 09:05:03/ });
const pose = (x: number) => ({ pose: { pose: { position: { x, y: 0, z: 0 }, orientation: { x: 0, y: 0, z: 0, w: 1 } } } });
const TRUTH = '/diff_drives/rover/ground_truth';

describe('RecordingSection', () => {
  it('lists the recordings with how long they are and what was set', async () => {
    setup();
    expect(await row()).toHaveTextContent(/停止距離 20 cm.*12\.3 秒.*34 kB/);
  });

  it('records with what is set now and the pillars, and says when it really began', async () => {
    const { bags, begin, finish, setRecordings } = setup([]);
    // The pillars go with it, so they have to be known.
    await waitFor(() => expect(button('記録を始める')).toBeEnabled());
    fireEvent.click(button('記録を始める'));
    await waitFor(() => expect(bags.record).toHaveBeenCalled());

    const note = parseNote(bags.record.mock.calls[0][0]);
    expect(note.conditions).toContainEqual(['制御', '安全制御']);
    expect(note.conditions).toContainEqual(['停止距離', '60 cm']);
    expect(note.pillars).toEqual([{ x: 1.5, y: 0, radius: 0.25 }]);
    expect(within(section()).getByRole('status')).toHaveTextContent('準備をしています');
    // Interrupting it before it began could miss it.
    expect(button('記録を終える')).toBeDisabled();

    begin();
    expect(within(section()).getByRole('status')).toHaveTextContent('記録しています');
    setRecordings([RECORDING]);
    fireEvent.click(button('記録を終える'));
    await finish();
    expect(bags.stop).toHaveBeenCalled();
    expect(await row()).toBeInTheDocument();
    expect(button('記録を始める')).toBeEnabled();
  });

  it('draws the replayed run on the map beside the one now, and keeps it until it is put away', async () => {
    const { bags, client, finish } = setup();
    fireEvent.click(within(await row()).getByRole('button', { name: /再生/ }));
    await waitFor(() => expect(bags.play).toHaveBeenCalledWith(RECORDING.id));

    act(() => {
      client.emit(TRUTH, pose(0.2));
      client.emit(`/replay${TRUTH}`, pose(0.9));
    });
    expect(screen.getByTestId('world-base-rover')).toHaveAttribute('transform', expect.stringContaining('translate(0.2 '));
    expect(screen.getByTestId('world-replay-rover')).toHaveAttribute('transform', expect.stringContaining('translate(0.9 '));
    // Where the pillars were then.
    expect(screen.getByTestId('world-replay-pillar-1')).toHaveAttribute('cx', '1.2');

    await finish();
    expect(screen.getByTestId('world-replay-rover')).toBeInTheDocument();
    fireEvent.click(button('図から消す'));
    expect(screen.queryByTestId('world-replay-rover')).not.toBeInTheDocument();
    expect(screen.queryByTestId('world-replay-pillar-1')).not.toBeInTheDocument();
  });

  describe('lets the replay go on', () => {
    const CLOCK = '/replay/clock';
    const RESUME = '/rosbag2_player/resume';
    const replay = async () => {
      const resume = vi.fn();
      const all = setup();
      all.client.services.set(RESUME, resume);
      fireEvent.click(within(await row()).getByRole('button', { name: /再生/ }));
      await waitFor(() => expect(all.bags.play).toHaveBeenCalled());
      return { ...all, resume, hear: () => act(async () => all.client.emit(CLOCK, {})) };
    };

    it('when it is heard, as what it sends before that is lost', async () => {
      const { client, resume, hear, finish } = await replay();
      expect(client.subscriberCount(CLOCK)).toBe(1);
      // Topics are subscribed in this order: one heard on the last is heard on all.
      const topics = [...client.subscriptions.keys()];
      expect(topics.indexOf(CLOCK)).toBeGreaterThan(topics.indexOf(`/replay${TRUTH}`));
      expect(resume).not.toHaveBeenCalled();

      await hear();
      await hear();
      expect(resume).toHaveBeenCalledTimes(1);
      expect(client.callService).toHaveBeenCalledWith(RESUME, 'rosbag2_interfaces/srv/Resume', {});

      await finish();
      expect(client.subscriberCount(CLOCK)).toBe(0);
    });

    it('asking again when that failed', async () => {
      const { resume, hear } = await replay();
      resume.mockImplementationOnce(() => {
        throw new Error('service does not exist');
      });
      await hear();
      await hear();
      await hear();
      expect(resume).toHaveBeenCalledTimes(2);
    });

    it('for each replay anew', async () => {
      const { resume, hear, finish } = await replay();
      await hear();
      await finish();
      fireEvent.click(within(await row()).getByRole('button', { name: /再生/ }));
      await hear();
      expect(resume).toHaveBeenCalledTimes(2);
    });
  });

  it('can be ended, and neither records nor replays something else meanwhile', async () => {
    const { bags } = setup();
    fireEvent.click(within(await row()).getByRole('button', { name: /再生/ }));
    await waitFor(() => expect(bags.play).toHaveBeenCalled());
    expect(button('記録を始める')).toBeDisabled();
    expect(within(await row()).getByRole('button', { name: /再生/ })).toBeDisabled();

    fireEvent.click(button('再生を止める'));
    await waitFor(() => expect(button('記録を始める')).toBeEnabled());
    expect(bags.stop).toHaveBeenCalledTimes(1);
  });

  it('asks once more before it removes one, as it cannot be brought back', async () => {
    const { bags } = setup();
    fireEvent.click(within(await row()).getByRole('button', { name: /削除/ }));
    expect(bags.remove).not.toHaveBeenCalled();
    fireEvent.click(within(await row()).getByRole('button', { name: 'やめる' }));
    fireEvent.click(within(await row()).getByRole('button', { name: /削除/ }));
    fireEvent.click(within(await row()).getByRole('button', { name: '元に戻せません。削除する' }));
    await waitFor(() => expect(within(section()).queryByRole('row', { name: /12\/13/ })).not.toBeInTheDocument());
    expect(bags.remove).toHaveBeenCalledWith(RECORDING.id);
  });

  it('keeps the replayed run on the map when its recording could not be removed', async () => {
    const { bags, client, finish } = setup();
    bags.remove.mockResolvedValueOnce({ ok: false, error: 'Device or resource busy' });
    fireEvent.click(within(await row()).getByRole('button', { name: /再生/ }));
    await waitFor(() => expect(bags.play).toHaveBeenCalledWith(RECORDING.id));
    act(() => {
      client.emit(TRUTH, pose(0.2));
      client.emit(`/replay${TRUTH}`, pose(0.9));
    });
    await finish();

    fireEvent.click(within(await row()).getByRole('button', { name: /削除/ }));
    fireEvent.click(within(await row()).getByRole('button', { name: '元に戻せません。削除する' }));

    await waitFor(() => expect(within(section()).getByRole('alert')).toHaveTextContent('Device or resource busy'));
    expect(screen.getByTestId('world-replay-rover')).toBeInTheDocument();
  });

  it('only lets one that was cut off be removed', async () => {
    setup([{ ...RECORDING, seconds: null, topics: [], note: '' }]);
    expect(await row()).toHaveTextContent('途中で切れた');
    expect(within(await row()).getByRole('button', { name: /再生/ })).toBeDisabled();
    expect(within(await row()).getByRole('button', { name: /削除/ })).toBeEnabled();
  });

  it('says why something failed', async () => {
    const { bags, finish } = setup();
    // The pillars go with it, so they have to be known.
    await waitFor(() => expect(button('記録を始める')).toBeEnabled());
    fireEvent.click(button('記録を始める'));
    await waitFor(() => expect(bags.record).toHaveBeenCalled());
    await finish({ ok: false, error: 'No space left on device' });
    expect(within(section()).getByRole('alert')).toHaveTextContent('No space left on device');
    expect(button('記録を始める')).toBeEnabled();
  });

  it('needs a base to record, and the connection', async () => {
    const { update } = setup();
    update(['/world']);
    expect(button('記録を始める')).toBeDisabled();
    update(NODES, false);
    expect(button('記録を始める')).toBeDisabled();
  });

  it('is left out where nothing can be recorded', () => {
    const client = new FakeRosClient();
    render(<WorldPanel client={client} connected active nodes={NODES} />);
    expect(screen.queryByRole('region', { name: '走行の記録' })).not.toBeInTheDocument();
  });
});
