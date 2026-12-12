// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeRosClient } from '../ros/testing/FakeRosClient';
import { WorldPanel } from './WorldPanel';

const NODES = ['/device_manager', '/diff_drives/rover', '/safety_controller', '/world'];
const pose = (x: number) => ({ pose: { pose: { position: { x, y: 0, z: 0 }, orientation: { x: 0, y: 0, z: 0, w: 1 } } } });

function setup(nodes = NODES) {
  const client = new FakeRosClient();
  client.state = 'connected';
  client.params.set('/world:pillars', ['1.5, 0.0, 0.25']);
  client.params.set('/safety_controller:threshold', 42);
  client.params.set('/safety_controller:sensor_timeout', 1);
  client.params.set('/diff_drives/rover:max_acceleration', 0.5);
  const starts = vi.fn((_request: Record<string, unknown>) => ({ success: true, message: 'started' }));
  client.services.set('/world/start_run', starts);
  const save = vi.fn(async (_csv: string) => ({ ok: true as const, path: '/docs/lab.csv' }));
  const panel = (shown: string[] | null, connected = true) => (
    <WorldPanel client={client} connected={connected} active nodes={shown} trialFiles={{ save }} />
  );
  const { rerender } = render(panel(nodes));
  /** Plays one run: the base drives until `stop`, and stands there until the run is over. */
  const drive = async (stop: number) => {
    await act(() => vi.advanceTimersByTimeAsync(400));
    const started = starts.mock.calls.length;
    for (let x = 0, t = 0; t < 50 && starts.mock.calls.length === started; t++, x = Math.min(stop, x + 0.05)) {
      await act(async () => {
        client.emit('/world/rover/clearance', { data: Math.max(0, 1.07 - x) });
        client.emit('/diff_drives/rover/ground_truth', pose(x));
        await vi.advanceTimersByTimeAsync(100);
      });
    }
  };
  return { client, starts, save, drive, update: (shown: string[] | null, connected = true) => rerender(panel(shown, connected)) };
}

const section = () => within(screen.getByRole('region', { name: '繰り返し試験' }));
const button = (name: string) => section().getByRole('button', { name });
const field = (name: string) => section().getByRole('spinbutton', { name });
const set = (name: string, value: string) => fireEvent.change(field(name), { target: { value } });
/** Lets what was just begun or stopped take its course. */
const settle = () => act(() => vi.advanceTimersByTimeAsync(0));
const begin = async () => {
  fireEvent.click(button('試験を始める'));
  // It waits a moment before it reads what is set.
  await act(() => vi.advanceTimersByTimeAsync(400));
};

describe('the trial section of WorldPanel', () => {
  beforeEach(() => void vi.useFakeTimers({ shouldAdvanceTime: true }));
  afterEach(() => void vi.useRealTimers());

  it('asks for 20 runs that touch nothing, unless told otherwise', () => {
    setup();

    expect(field('回数')).toHaveValue(20);
    expect(field('残すすき間（cm）')).toHaveValue(0);
    expect(field('制限時間（秒）')).toHaveValue(20);
    expect(section().queryByRole('combobox')).toBeNull();
  });

  it('repeats the run, and says how many passed and why the others did not', async () => {
    const { starts, drive } = setup();
    set('回数', '3');
    set('残すすき間（cm）', '5');

    await begin();
    expect(section().getByRole('status')).toHaveTextContent('1 / 3 回目');
    await drive(0.9);
    expect(section().getByRole('status')).toHaveTextContent('2 / 3 回目');
    await drive(1.1);
    await drive(1.05);

    expect(section().getByRole('status')).toHaveTextContent('3 回中 1 回合格');
    expect(section().getByRole('status')).toHaveTextContent('衝突 1 回・すき間不足 1 回');
    expect(section().getByRole('status')).toHaveTextContent('最小のすき間 0.0〜17.0 cm');
    expect(section().getByText(/停止距離 42 cm・有効時間 1 秒・加速の限界 0\.5 m\/s²/)).toBeInTheDocument();
    const rows = section().getAllByRole('row', { name: /^\d/ });
    expect(rows.map((row) => within(row).getAllByRole('cell')[0].textContent)).toEqual(['合格', '衝突', 'すき間不足']);
    expect(starts).toHaveBeenCalledTimes(3);
    expect(section().queryByText(/95%/)).toBeNull();
  });

  it('says how little a full score proves', async () => {
    const { drive } = setup();
    set('回数', '2');

    await begin();
    await drive(0.9);
    await drive(0.9);

    expect(section().getByRole('status')).toHaveTextContent('2 回中 2 回合格');
    expect(section().getByText(/失敗は多くても 78% ほど/)).toHaveTextContent('95%');
  });

  it('keeps what would disturb the runs out of reach while they go on, and can be stopped', async () => {
    const { drive } = setup();
    await begin();

    expect(screen.getByRole('button', { name: '最初の位置に戻す' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '柱を追加' })).toBeDisabled();
    expect(screen.getByRole('button', { name: /^柱 1（/ })).toHaveAttribute('tabindex', '-1');
    expect(field('回数')).toBeDisabled();
    await drive(0.9);

    fireEvent.click(button('中止'));
    await settle();

    expect(section().getByRole('status')).toHaveTextContent('中止しました');
    expect(section().getByRole('status')).toHaveTextContent('1 回中 1 回合格');
    // One run that passed of the twenty asked for is no full score.
    expect(section().queryByText(/95%/)).toBeNull();
    expect(screen.getByRole('button', { name: '最初の位置に戻す' })).toBeEnabled();
    expect(button('試験を始める')).toBeEnabled();
  });

  it('stops when the connection ends, and when the base is gone', async () => {
    const { update } = setup();
    await begin();
    update(null, false);
    await settle();
    update(NODES);
    expect(section().getByRole('status')).toHaveTextContent('つながりが切れました');

    await begin();
    update(['/world']);
    await settle();
    expect(section().getByRole('status')).toHaveTextContent('rover がなくなりました');
  });

  it('stops when a controller is started on the way', async () => {
    const { drive, update } = setup(NODES.filter((node) => node !== '/safety_controller'));
    await begin();
    await drive(0.9);
    update(NODES);
    await drive(0.9);

    expect(section().getByRole('status')).toHaveTextContent('設定が変わりました（安全制御・停止距離・有効時間）');
    expect(section().getByRole('status')).toHaveTextContent('1 回中 1 回合格');
  });

  it('keeps the last five trials to compare, also when the room was ended in between', async () => {
    const { drive, client, update } = setup();
    set('回数', '1');
    for (const threshold of [10, 20, 30, 40, 50, 60]) {
      client.params.set('/safety_controller:threshold', threshold);
      await begin();
      await drive(0.9);
    }
    update(['/diff_drives/rover']);
    update(NODES);

    const before = within(section().getByRole('table', { name: 'これまでの試験' }));
    const rows = before.getAllByRole('row').slice(1);
    expect(rows.map((row) => row.textContent)).toEqual([50, 40, 30, 20].map((cm) => expect.stringContaining(`停止距離 ${cm} cm`)));
    expect(rows[0]).toHaveTextContent('1 / 1');
  });

  it('saves the trial shown as CSV', async () => {
    const { drive, save } = setup();
    set('回数', '1');
    await begin();
    await drive(0.9);

    fireEvent.click(button('CSV で保存'));

    await waitFor(() => expect(section().getByText('保存しました: lab.csv')).toBeInTheDocument());
    expect(save.mock.calls[0][0]).toContain('停止距離,42 cm');
    expect(save.mock.calls[0][0]).toContain('1,合格,17.0,');
  });

  it('says why it could not be saved', async () => {
    const { drive, save } = setup();
    save.mockResolvedValueOnce({ ok: false, error: 'EACCES' } as never);
    set('回数', '1');
    await begin();
    await drive(0.9);

    fireEvent.click(button('CSV で保存'));

    await waitFor(() => expect(section().getByRole('alert')).toHaveTextContent('EACCES'));
  });

  it('lets one of several bases be picked, and has none to try without a base', async () => {
    const { client, update } = setup([...NODES, '/diff_drives/cart']);
    fireEvent.change(section().getByRole('combobox', { name: '車体' }), { target: { value: 'rover' } });

    await begin();

    expect(client.subscriberCount('/world/rover/clearance')).toBeGreaterThan(1);
    update(['/world']);
    await settle();
    expect(button('試験を始める')).toBeDisabled();
  });

  it('does not begin with a number that is out of range', () => {
    setup();

    set('回数', '0');
    expect(button('試験を始める')).toBeDisabled();
    set('回数', '2.5');
    expect(button('試験を始める')).toBeDisabled();
    set('回数', '');
    expect(button('試験を始める')).toBeDisabled();
    set('回数', '100');
    expect(button('試験を始める')).toBeEnabled();
  });
});
