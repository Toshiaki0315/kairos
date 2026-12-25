// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NodeRunnerApi } from '../../electron/ipc';
import { FakeRosClient } from '../ros/testing/FakeRosClient';
import { serveGraph } from '../ros/testing/serveGraph';
import { codeMark, MAX_CODE_BYTES, SCRIPTS_STORAGE_KEY, serializeScripts } from './nodeScripts';
import { STARTER_CODE } from './nodeTemplates';
import { fakeNodeRunner } from './testing/fakeNodeRunner';
import { useNodeScripts } from './useNodeScripts';
import { WorldPanel, type WorldPanelProps } from './WorldPanel';

function PanelWithNodes({ api, ...props }: WorldPanelProps & { api?: NodeRunnerApi }) {
  return <WorldPanel {...props} ownNodes={useNodeScripts(api)} />;
}

const NODES = ['/device_manager', '/diff_drives/rover', '/safety_controller', '/world'];
const INPUT = '/diff_drives/rover/cmd_vel';
const pose = (x: number) => ({ pose: { pose: { position: { x, y: 0, z: 0 }, orientation: { x: 0, y: 0, z: 0, w: 1 } } } });

function setup(nodes = NODES, api?: NodeRunnerApi) {
  const client = new FakeRosClient();
  client.state = 'connected';
  serveGraph(client, { '/diff_drives/rover': [], '/safety_controller': [INPUT], '/world': [] });
  client.params.set('/world:pillars', ['1.5, 0.0, 0.25']);
  client.params.set('/safety_controller:threshold', 42);
  client.params.set('/safety_controller:sensor_timeout', 1);
  client.params.set('/diff_drives/rover:max_acceleration', 0.5);
  const starts = vi.fn((_request: Record<string, unknown>) => ({ success: true, message: 'started' }));
  client.services.set('/world/start_run', starts);
  const onTested = vi.fn();
  const save = vi.fn(async (_csv: string) => ({ ok: true as const, path: '/docs/lab.csv' }));
  const panel = (shown: string[] | null, connected = true) => (
    <PanelWithNodes api={api} client={client} connected={connected} active nodes={shown} trialFiles={{ save }} onTested={onTested} />
  );
  const { rerender } = render(panel(nodes));
  /** Plays one run: the base drives until `stop`, and stands there until the run is over. */
  const drive = async (stop: number) => {
    await act(() => vi.advanceTimersByTimeAsync(400));
    const started = starts.mock.calls.length;
    for (let x = 0, t = 0; t < 50 && starts.mock.calls.length === started; t++, x = Math.min(stop, x + 0.05)) {
      await act(async () => {
        client.emit(INPUT, {});
        client.emit('/world/rover/clearance', { data: Math.max(0, 1.07 - x) });
        client.emit('/diff_drives/rover/ground_truth', pose(x));
        await vi.advanceTimersByTimeAsync(100);
      });
    }
  };
  return { client, onTested, starts, save, drive, update: (shown: string[] | null, connected = true) => rerender(panel(shown, connected)) };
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
  beforeEach(() => localStorage.clear());
  beforeEach(() => void vi.useFakeTimers({ shouldAdvanceTime: true }));
  afterEach(() => void vi.useRealTimers());

  it('asks for 20 runs that touch nothing, unless told otherwise', () => {
    setup();

    expect(field('回数')).toHaveValue(20);
    expect(field('残すすき間（cm）')).toHaveValue(0);
    expect(field('制限時間（秒）')).toHaveValue(20);
    expect(section().queryByRole('combobox', { name: '車体' })).toBeNull();
    expect(section().getByRole('combobox', { name: '変えるもの' })).toHaveValue('');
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

  it('tells of each test once, when it ended', async () => {
    const { drive, onTested } = setup();
    set('回数', '1');
    await begin();
    expect(onTested).not.toHaveBeenCalled();
    await drive(0.9);
    await settle();
    expect(onTested).toHaveBeenCalledTimes(1);
    expect(onTested.mock.calls[0][0]).toMatchObject({ state: 'done', runs: [{ verdict: 'pass' }], facts: { threshold: 42 } });

    fireEvent.change(section().getByRole('combobox', { name: '変えるもの' }), { target: { value: 'threshold' } });
    await begin();
    fireEvent.click(button('中止'));
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(onTested).toHaveBeenCalledTimes(2);
    expect(onTested.mock.calls[1][0]).toMatchObject({ state: 'stopped', parameter: 'threshold' });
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

  it('stops when the safety controller is started on the way, as its commands get mixed with those of another node', async () => {
    const { client, drive } = setup();
    const others = { '/diff_drives/rover': [], '/world': [], '/my_stopper': [INPUT] };
    serveGraph(client, others);
    await begin();
    await drive(0.9);
    serveGraph(client, { ...others, '/safety_controller': [INPUT] });
    await drive(0.9);

    expect(section().getByRole('status')).toHaveTextContent('rover への指令が混ざります（/my_stopper・安全制御）');
    expect(section().getByRole('status')).toHaveTextContent('1 回中 1 回合格');
    expect(section().getByText(/制御 \/my_stopper・加速の限界/)).toBeInTheDocument();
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

  const vary = (what: string) => fireEvent.change(section().getByRole('combobox', { name: '変えるもの' }), { target: { value: what } });

  it('offers to vary what the controller goes by, and says how long that takes', () => {
    setup();
    expect(section().queryByRole('spinbutton', { name: 'から（cm）' })).toBeNull();

    vary('threshold');
    set('から（cm）', '20');
    set('まで（cm）', '60');
    set('きざみ（cm）', '10');
    expect(section().getByText(/5 通り × 20 回 = 100 回。およそ 10 分/)).toBeInTheDocument();
    expect(button('試験を始める')).toBeEnabled();
    set('きざみ（cm）', '1');
    expect(section().getByText(/2〜20 通り/)).toBeInTheDocument();
    expect(button('試験を始める')).toBeDisabled();

    vary('sensor_timeout');
    expect(field('から（秒）')).toBeInTheDocument();
    expect(button('試験を始める')).toBeEnabled();
  });

  it('tries one value after the other, and shows how many runs pass with each', async () => {
    const { drive, client, save } = setup();
    vary('threshold');
    set('から（cm）', '20');
    set('まで（cm）', '60');
    set('きざみ（cm）', '40');
    set('回数', '2');

    await begin();
    await act(() => vi.advanceTimersByTimeAsync(400));
    expect(section().getByRole('status')).toHaveTextContent('停止距離 20 cm（1 / 2 通り目）・1 / 2 回目');
    expect(screen.getByRole('button', { name: '最初の位置に戻す' })).toBeDisabled();
    expect(section().getByRole('combobox', { name: '変えるもの' })).toBeDisabled();
    await drive(1.1);
    await drive(1.1);
    await act(() => vi.advanceTimersByTimeAsync(400));
    expect(section().getByRole('status')).toHaveTextContent('停止距離 60 cm（2 / 2 通り目）');
    await drive(0.9);
    await drive(0.9);
    await settle();

    const rows = within(section().getByRole('table', { name: '値ごとの結果' })).getAllByRole('row').slice(1);
    expect(rows.map((row) => row.textContent)).toEqual([
      expect.stringMatching(/^20 cm0 \/ 20〜66%衝突 2 回0\.0/),
      expect.stringMatching(/^60 cm2 \/ 234〜100%—17\.0/),
    ]);
    expect(section().getByRole('status')).toHaveTextContent('すべて合格した値: 60 cm');
    expect(section().getByRole('figure', { name: '停止距離と合格の割合' })).toBeInTheDocument();
    expect(section().getByText(/有効時間 1 秒・加速の限界 0\.5 m\/s²/)).not.toHaveTextContent('停止距離');
    expect(client.params.get('/safety_controller:threshold')).toBe(42);
    expect(button('試験を始める')).toBeEnabled();

    fireEvent.click(button('CSV で保存'));
    await waitFor(() => expect(section().getByText('保存しました: lab.csv')).toBeInTheDocument());
    expect(save.mock.calls[0][0]).toContain('変えたもの,停止距離 (cm)');

    // Trials of one setting are kept apart from it.
    vary('');
    expect(section().queryByRole('table')).toBeNull();
    vary('threshold');
    expect(section().getByRole('table', { name: '値ごとの結果' })).toBeInTheDocument();
  });

  it('tells the values apart when pointed at in the chart', async () => {
    const { drive } = setup();
    vary('threshold');
    set('から（cm）', '20');
    set('まで（cm）', '60');
    set('きざみ（cm）', '40');
    set('回数', '1');
    await begin();
    await act(() => vi.advanceTimersByTimeAsync(400));
    await drive(1.1);
    await act(() => vi.advanceTimersByTimeAsync(400));
    await drive(0.9);
    await settle();

    const columns = section().getAllByTestId('sweep-column');
    expect(columns).toHaveLength(2);
    fireEvent.mouseEnter(columns[1]);
    expect(section().getByTestId('chart-tooltip')).toHaveTextContent('60 cm');
    expect(section().getByTestId('chart-tooltip')).toHaveTextContent('1 / 1');
    fireEvent.mouseLeave(columns[1]);
    expect(section().queryByTestId('chart-tooltip')).toBeNull();
  });

  it('can be stopped while it varies, says why, and keeps what it has', async () => {
    const { drive, client } = setup();
    vary('threshold');
    set('回数', '1');
    await begin();
    await act(() => vi.advanceTimersByTimeAsync(400));
    await drive(0.9);
    await act(() => vi.advanceTimersByTimeAsync(400));

    fireEvent.click(button('中止'));
    await settle();

    expect(section().getByRole('status')).toHaveTextContent('中止しました');
    expect(within(section().getByRole('table', { name: '値ごとの結果' })).getAllByRole('row')).toHaveLength(2);
    expect(client.params.get('/safety_controller:threshold')).toBe(42);
    expect(button('試験を始める')).toBeEnabled();
  });

  const choose = (what: string, value: string) => fireEvent.change(section().getByRole('combobox', { name: what }), { target: { value } });

  describe('with a node of one\'s own', () => {
    /** Only the base and the node, which is in the graph while it runs. */
    function withNode() {
      const runner = fakeNodeRunner();
      const test = setup(['/diff_drives/rover', '/world'], runner.api);
      const devices = { '/diff_drives/rover': [], '/world': [] };
      serveGraph(test.client, devices);
      const run = vi.mocked(runner.api.run).getMockImplementation()!;
      vi.mocked(runner.api.run).mockImplementation((name, code) => {
        serveGraph(test.client, { ...devices, '/mine': [INPUT] });
        return run(name, code);
      });
      vi.mocked(runner.api.stop).mockImplementation(async (name) => {
        serveGraph(test.client, devices);
        await runner.finish(name, { ok: true, exitCode: null });
      });
      return { ...test, ...runner };
    }

    it('can be picked by its name, and drives each run anew', async () => {
      const { api, drive, onTested } = withNode();
      const what = section().getByRole('combobox', { name: '動かすもの' });
      expect(within(what).getAllByRole('option').map((option) => option.textContent)).toEqual(['いま動いている制御', 'my_node']);
      choose('動かすもの', '1');
      set('回数', '2');

      await begin();
      expect(what).toBeDisabled();
      await drive(0.9);
      await drive(0.9);
      await settle();

      expect(section().getByRole('status')).toHaveTextContent('2 回中 2 回合格');
      expect(vi.mocked(api.run).mock.calls).toEqual([['my_node', STARTER_CODE], ['my_node', STARTER_CODE]]);
      expect(api.stop).toHaveBeenCalledTimes(2);
      expect(section().getByText(new RegExp(`制御 my_node（コード ${codeMark(STARTER_CODE)}）`))).toBeInTheDocument();
      expect(onTested).toHaveBeenCalledTimes(1);
      expect(button('試験を始める')).toBeEnabled();
    });

    it('says how it ended when it broke down before the base moved', async () => {
      const { emit, finish } = withNode();
      choose('動かすもの', '1');
      await begin();

      emit('my_node', 'SyntaxError: invalid syntax\n');
      await finish('my_node', { ok: true, exitCode: 1 });
      await settle();

      expect(section().getByRole('status')).toHaveTextContent('my_node が、車体が走り出す前に終わりました（終了コード 1: SyntaxError: invalid syntax）');
      expect(button('試験を始める')).toBeEnabled();
    });

    it('does not begin with a node whose code is too long to run, and says so', () => {
      const code = 'x'.repeat(MAX_CODE_BYTES + 1);
      localStorage.setItem(SCRIPTS_STORAGE_KEY, serializeScripts([{ id: '1', name: 'huge', code }, { id: '2', name: 'small', code: 'pass' }]));
      withNode();

      choose('動かすもの', '1');
      expect(button('試験を始める')).toBeDisabled();
      expect(section().getByText(/コードが長すぎて実行できません/)).toBeInTheDocument();

      choose('動かすもの', '2');
      expect(button('試験を始める')).toBeEnabled();
      expect(section().queryByText(/長すぎて/)).toBeNull();
    });

    it('does not offer to vary what only the safety controller goes by', () => {
      withNode();
      vary('threshold');
      expect(field('から（cm）')).toBeInTheDocument();

      choose('動かすもの', '1');

      expect(section().queryByRole('combobox', { name: '変えるもの' })).toBeNull();
      expect(section().queryByRole('spinbutton', { name: 'から（cm）' })).toBeNull();
      expect(button('試験を始める')).toBeEnabled();
    });
  });

  it('has only what runs already to try outside the app', () => {
    setup();

    expect(section().queryByRole('combobox', { name: '動かすもの' })).toBeNull();
  });

  it('can ask the base to keep going instead, and then tells how far it went', async () => {
    const { client, starts, save } = setup();
    expect(section().getByRole('combobox', { name: '合格の条件' })).toHaveValue('stop');
    choose('合格の条件', 'go');
    set('回数', '1');
    set('制限時間（秒）', '5');
    await begin();
    await act(() => vi.advanceTimersByTimeAsync(400));
    for (let t = 0; t < 60 && starts.mock.calls.length === 1; t++) {
      await act(async () => {
        client.emit(INPUT, {});
        client.emit('/world/rover/clearance', { data: 0.4 });
        client.emit('/diff_drives/rover/ground_truth', pose((t % 20 < 10 ? t % 10 : 10 - (t % 10)) * 0.05));
        await vi.advanceTimersByTimeAsync(100);
      });
    }

    expect(section().getByRole('status')).toHaveTextContent('1 回中 1 回合格');
    expect(section().getByRole('status')).toHaveTextContent(/走った距離 2\.\d〜2\.\d m/);
    expect(within(section().getByRole('table', { name: '回ごとの結果' })).getByRole('row', { name: /^1/ })).toHaveTextContent(/合格40\.0 cm—2\.\d m/);
    fireEvent.click(button('CSV で保存'));
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(save.mock.calls[0][0]).toContain('合格の条件,走り続ける');
  });
});
