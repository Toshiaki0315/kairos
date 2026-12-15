import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeRosClient } from '../ros/testing/FakeRosClient';
import { deviceGraph } from '../test/rosGraphFixtures';
import { MISSION_STORAGE_KEY, MissionPanel } from './MissionPanel';
import { EMERGENCY_STOP_TOPIC, MISSIONS } from './missions';

// @vitest-environment jsdom

const ONE_SENSOR = deviceGraph(['front'], ['main']);
const TWO_SENSORS = deviceGraph(['front', 'rear'], ['main']);
const twist = (x: number) => ({ linear: { x, y: 0, z: 0 }, angular: { x: 0, y: 0, z: 0 } });

function setup(graph = ONE_SENSOR) {
  const client = new FakeRosClient();
  const utils = render(<MissionPanel client={client} graph={graph} />);
  const rerender = (next: typeof graph) => utils.rerender(<MissionPanel client={client} graph={next} />);
  return { ...utils, client, rerender };
}

const tick = () => act(() => vi.advanceTimersByTime(500));
const picker = () => screen.getByRole('combobox', { name: 'ミッションを選ぶ' });
const missionOption = (name: RegExp) => within(picker()).getByRole<HTMLOptionElement>('option', { name });
const pick = (name: RegExp) => fireEvent.change(picker(), { target: { value: missionOption(name).value } });
const detail = () => screen.getByRole('region', { name: '選択中のミッション' });

describe('MissionPanel', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
  });
  afterEach(() => vi.useRealTimers());

  it('lists every mission with no progress, and shows the first one', () => {
    setup();
    expect(within(picker()).getAllByRole('option')).toHaveLength(MISSIONS.length);
    // One drop-down instead of a button per mission, which took several rows.
    expect(screen.queryByRole('list', { name: 'ミッション一覧' })).not.toBeInTheDocument();
    expect(screen.getByText(`達成 0 / ${MISSIONS.length}`)).toBeInTheDocument();
    expect(missionOption(/センサーを増やす/).selected).toBe(true);
    expect(within(detail()).getByText(/2 台目の距離センサーを追加/)).toBeInTheDocument();
    expect(within(detail()).getByText('挑戦中')).toBeInTheDocument();
  });

  it('groups the missions in the list by chapter', () => {
    setup();
    const groups = within(picker()).getAllByRole('group');

    expect(groups.map((g) => g.getAttribute('label'))).toEqual([
      'トピックの基本',
      'デバイスを組み合わせる',
      'ワークベンチを使う',
      'サンプルと応用',
      '走行環境で試す',
    ]);
    expect(within(groups[0]).getAllByRole('option').map((o) => o.textContent)).toEqual([
      '1. センサーを増やす',
      '2. 障害物の前で止める',
      '3. 非常停止をかける',
      '4. 制御ノードなしで動かす',
      '5. つなぎ変える',
    ]);
    expect(within(groups[3]).getByRole('option', { name: '23. モーターが自分で止まる' })).toBeInTheDocument();
  });

  it('steps to the previous and the next mission, done or not, and stops at either end', () => {
    setup();
    const previous = screen.getByRole('button', { name: '前のミッションを選ぶ' });
    const next = screen.getByRole('button', { name: '次のミッションを選ぶ' });
    expect(previous).toBeDisabled();

    fireEvent.click(within(detail()).getByRole('button', { name: 'ヒントを見る (1/2)' }));
    fireEvent.click(next);
    expect(missionOption(/^2\. 障害物の前で止める/).selected).toBe(true);
    expect(within(detail()).getByRole('heading')).toHaveTextContent('ミッション 2: 障害物の前で止める');
    // Each mission starts with its hints closed.
    expect(within(detail()).queryByRole('listitem')).not.toBeInTheDocument();

    fireEvent.click(previous);
    expect(missionOption(/^1\. センサーを増やす/).selected).toBe(true);

    pick(/^27\. /);
    expect(next).toBeDisabled();
    expect(previous).toBeEnabled();
  });

  it('reveals the hints one at a time', async () => {
    setup();
    expect(within(detail()).queryByRole('listitem')).not.toBeInTheDocument();

    fireEvent.click(within(detail()).getByRole('button', { name: 'ヒントを見る (1/2)' }));
    expect(within(detail()).getAllByRole('listitem')).toHaveLength(1);

    fireEvent.click(within(detail()).getByRole('button', { name: 'ヒントを見る (2/2)' }));
    expect(within(detail()).getAllByRole('listitem')).toHaveLength(2);
    expect(within(detail()).queryByRole('button', { name: /ヒントを見る/ })).not.toBeInTheDocument();
  });

  it('completes a mission when the graph meets its goal, and reveals what it teaches', async () => {
    const { rerender } = setup();
    expect(within(detail()).queryByText(/DDS の自動発見/)).not.toBeInTheDocument();

    rerender(TWO_SENSORS);
    await tick();

    expect(within(detail()).getByText('達成！')).toBeInTheDocument();
    expect(within(detail()).getByText(/DDS の自動発見/)).toBeInTheDocument();
    expect(missionOption(/^1\. センサーを増やす（達成）$/)).toBeInTheDocument();
    expect(screen.getByText(`達成 1 / ${MISSIONS.length}`)).toBeInTheDocument();
  });

  it('completes a mission from the messages on the devices\' topics', async () => {
    const { client } = setup();
    pick(/障害物の前で止める/);

    act(() => {
      client.emit('/sensors/front/distance', { data: 12 });
      client.emit('/motors/main/cmd_vel', twist(0));
    });
    await tick();

    expect(within(detail()).getByText('達成！')).toBeInTheDocument();
  });

  it('subscribes to the watched topics and lets them go when unmounted', () => {
    const { client, unmount } = setup();
    for (const topic of [EMERGENCY_STOP_TOPIC, '/sensors/front/distance', '/motors/main/cmd_vel']) {
      expect(client.subscriberCount(topic)).toBe(1);
    }
    unmount();
    expect(client.subscriberCount('/sensors/front/distance')).toBe(0);
  });

  it('keeps a completed mission, also after the goal is undone and the panel is opened again', async () => {
    const { rerender, unmount } = setup();
    rerender(TWO_SENSORS);
    await tick();
    rerender(ONE_SENSOR);
    await tick();
    expect(screen.getByText(`達成 1 / ${MISSIONS.length}`)).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem(MISSION_STORAGE_KEY) ?? '[]')).toEqual(['add-sensor']);

    unmount();
    setup();
    expect(screen.getByText(`達成 1 / ${MISSIONS.length}`)).toBeInTheDocument();
  });

  it('moves on to the next unfinished mission', async () => {
    const { rerender } = setup();
    rerender(TWO_SENSORS);
    await tick();

    fireEvent.click(within(detail()).getByRole('button', { name: '次のミッションへ' }));

    expect(missionOption(/障害物の前で止める/).selected).toBe(true);
  });

  it('reads the watched parameters and completes a mission that depends on them', async () => {
    const { client } = setup();
    pick(/止まる距離を変える/);
    await act(async () => {}); // the first read, made on opening, finds the default
    client.params.set('/safety_controller:threshold', 40);

    // The threshold is read once a second; the messages must still be fresh when it has been.
    await act(async () => vi.advanceTimersByTime(1_000));
    expect(client.getParameter).toHaveBeenCalledWith('/safety_controller', 'threshold');
    act(() => {
      client.emit('/sensors/front/distance', { data: 30 });
      client.emit('/motors/main/cmd_vel', twist(0));
    });
    await tick();

    expect(within(detail()).getByText('達成！')).toBeInTheDocument();
  });

  it('forgets an emergency stop sent to a controller that has been restarted since', async () => {
    // A new controller starts with the brake off, so the old `true` no longer says how it is.
    const { client, rerender } = setup();
    pick(/止まる距離を変える/);
    client.params.set('/safety_controller:threshold', 40);
    act(() => client.emit(EMERGENCY_STOP_TOPIC, { data: true }));
    await tick();

    rerender({ ...ONE_SENSOR, nodes: ONE_SENSOR.nodes.filter((n) => n.name !== '/safety_controller') });
    await tick();
    rerender(ONE_SENSOR);
    await act(async () => vi.advanceTimersByTime(1_000));
    act(() => {
      client.emit('/sensors/front/distance', { data: 30 });
      client.emit('/motors/main/cmd_vel', twist(0));
    });
    await tick();

    expect(within(detail()).getByText('達成！')).toBeInTheDocument();
  });

  it('reads no parameters of a node that is not running', async () => {
    const { client } = setup({ ...ONE_SENSOR, nodes: ONE_SENSOR.nodes.filter((n) => n.name !== '/safety_controller') });
    await act(async () => vi.advanceTimersByTime(3_000));
    expect(client.getParameter).not.toHaveBeenCalledWith('/safety_controller', expect.anything());
    // The motor runs, so its own parameter is read.
    expect(client.getParameter).toHaveBeenCalledWith('/motors/main', 'cmd_timeout');
  });

  it('does not count goals that had already ended when the panel first saw the action\'s status', async () => {
    const withServo = { ...ONE_SENSOR, nodes: [...ONE_SENSOR.nodes, { name: '/servos/arm', kind: 'device' as const, publishing: [], subscribing: ['/servos/arm/angle'] }] };
    const { client } = setup(withServo);
    pick(/アクションでサーボを動かす/);
    const goal = (id: string, status: number) => ({ goal_info: { goal_id: { uuid: id } }, status });

    act(() => client.emit('/servos/arm/move/_action/status', { status_list: [goal('old', 4)] }));
    await tick();
    expect(within(detail()).getByText('挑戦中')).toBeInTheDocument();

    act(() => client.emit('/servos/arm/move/_action/status', { status_list: [goal('old', 4), goal('new', 4)] }));
    await tick();
    expect(within(detail()).getByText('達成！')).toBeInTheDocument();
  });

  it('gathers the fixed frames of every /tf_static message: each publisher sends its own, once', async () => {
    const withServo = { ...ONE_SENSOR, nodes: [...ONE_SENSOR.nodes, { name: '/servos/arm', kind: 'device' as const, publishing: [], subscribing: ['/servos/arm/angle'] }] };
    const { client } = setup(withServo);
    pick(/座標系を足す/);
    const fixed = (parent: string, child: string) => ({
      transforms: [{ header: { frame_id: parent }, child_frame_id: child, transform: { translation: { x: 0.05, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 } } }],
    });

    expect(client.latchedTopics.has('/tf_static')).toBe(true);
    act(() => {
      client.emit('/tf_static', fixed('arm_tip', 'gripper'));
      client.emit('/tf_static', fixed('base', 'camera'));
    });
    await tick();

    expect(within(detail()).getByText('達成！')).toBeInTheDocument();
  });

  it('completes a mission from a service call made in the workbench', async () => {
    const client = new FakeRosClient();
    const refused = {
      service: '/device_manager/add_device',
      request: { kind: 'sensor', name: 'front' },
      response: { success: false, message: 'already exists' },
    };
    const { rerender } = render(<MissionPanel client={client} graph={ONE_SENSOR} serviceCalls={[]} />);
    await tick();
    expect(missionOption(/断られた返事を読む$/)).toBeInTheDocument();

    rerender(<MissionPanel client={client} graph={ONE_SENSOR} serviceCalls={[refused]} />);
    await tick();
    expect(missionOption(/断られた返事を読む（達成）$/)).toBeInTheDocument();
  });

  it('clears the record', async () => {
    localStorage.setItem(MISSION_STORAGE_KEY, JSON.stringify(['add-sensor', 'rewire']));
    setup();
    expect(screen.getByText(`達成 2 / ${MISSIONS.length}`)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '記録を消す' }));

    expect(screen.getByText(`達成 0 / ${MISSIONS.length}`)).toBeInTheDocument();
    expect(localStorage.getItem(MISSION_STORAGE_KEY)).toBeNull();
  });

  it('ignores a broken record', () => {
    localStorage.setItem(MISSION_STORAGE_KEY, '{not json');
    setup();
    expect(screen.getByText(`達成 0 / ${MISSIONS.length}`)).toBeInTheDocument();
  });

  describe('the sample a mission starts from', () => {
    const open = (name: string) => within(detail()).getByRole('button', { name });

    it('opens it once asked to, after saying the devices running are replaced', () => {
      const onOpenSample = vi.fn();
      render(<MissionPanel client={new FakeRosClient()} graph={ONE_SENSOR} onOpenSample={onOpenSample} />);
      pick(/自動運転車のブレーキを早める/);

      fireEvent.click(open('サンプル「自動運転車」を開く'));
      expect(within(detail()).getByText(/いま動いているデバイスは、サンプルのデバイスと入れ替わります/)).toBeInTheDocument();
      expect(onOpenSample).not.toHaveBeenCalled();

      fireEvent.click(open('やめる'));
      expect(within(detail()).queryByText(/入れ替わります/)).not.toBeInTheDocument();
      expect(onOpenSample).not.toHaveBeenCalled();

      fireEvent.click(open('サンプル「自動運転車」を開く'));
      fireEvent.click(open('入れ替えて開く'));
      expect(onOpenSample).toHaveBeenCalledWith('car');
      expect(within(detail()).queryByText(/入れ替わります/)).not.toBeInTheDocument();
    });

    it('forgets an unanswered question when another mission is chosen', () => {
      render(<MissionPanel client={new FakeRosClient()} graph={ONE_SENSOR} onOpenSample={vi.fn()} />);
      pick(/自動運転車のブレーキを早める/);
      fireEvent.click(open('サンプル「自動運転車」を開く'));

      pick(/赤い印で止まる/);

      expect(within(detail()).queryByText(/入れ替わります/)).not.toBeInTheDocument();
      expect(open('サンプル「搬送ロボット」を開く')).toBeInTheDocument();
    });

    it('is offered only for missions that start from a sample, and only where samples can be opened', () => {
      const { rerender } = render(<MissionPanel client={new FakeRosClient()} graph={ONE_SENSOR} onOpenSample={vi.fn()} />);
      expect(within(detail()).queryByRole('button', { name: /サンプル/ })).not.toBeInTheDocument();

      pick(/4 つのプロペラ/);
      expect(open('サンプル「ドローン」を開く')).toBeInTheDocument();

      rerender(<MissionPanel client={new FakeRosClient()} graph={ONE_SENSOR} />);
      expect(within(detail()).queryByRole('button', { name: /サンプル/ })).not.toBeInTheDocument();
    });
  });
});
