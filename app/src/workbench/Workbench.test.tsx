// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FakeRosClient } from '../ros/testing/FakeRosClient';
import { Workbench } from './Workbench';

const TOPICS = [{ name: '/motors/main/cmd_vel', type: 'geometry_msgs/msg/Twist' }];
const SERVICES = [{ name: '/device_manager/list_devices', type: 'kairos_interfaces/srv/ListDevices' }];
const PARAMETER_NODES = ['/sensors/front'];
const ACTIONS = [{ name: '/servos/arm/move', type: 'kairos_interfaces/action/MoveServo' }];

function setup(selected: (typeof TOPICS)[number] | null = null) {
  const client = new FakeRosClient();
  render(
    <Workbench
      client={client}
      connected
      topics={TOPICS}
      services={SERVICES}
      parameterNodes={PARAMETER_NODES}
      actions={ACTIONS}
      nodeNames={['/device_manager', '/sensors/front']}
      selectedTopic={selected}
      stats={null}
    />,
  );
  return { client };
}

const tab = (name: string) => screen.getByRole('tab', { name });

describe('Workbench', () => {
  it('opens on the inspector and switches to the topic injector', () => {
    setup();
    expect(tab('インスペクタ')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText(/クリックすると/)).toBeInTheDocument();

    fireEvent.click(tab('トピック送信'));

    expect(tab('トピック送信')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('combobox', { name: 'トピック名' })).toBeInTheDocument();
  });

  it('keeps the injector mounted while the inspector is shown, so a stream keeps running', () => {
    setup();
    fireEvent.click(tab('トピック送信'));
    fireEvent.change(screen.getByRole('combobox', { name: 'トピック名' }), {
      target: { value: '/motors/main/cmd_vel' },
    });
    fireEvent.click(tab('インスペクタ'));
    fireEvent.click(tab('トピック送信'));

    expect(screen.getByRole('combobox', { name: 'トピック名' })).toHaveValue('/motors/main/cmd_vel');
  });

  it('has the driving world next to the inspector, with room for its map', () => {
    setup();
    const tabs = screen.getAllByRole('tab').map((t) => t.textContent);
    expect(tabs.slice(0, 2)).toEqual(['インスペクタ', '走行環境']);
    const workbench = screen.getByRole('region', { name: 'ワークベンチ' });
    expect(workbench).not.toHaveClass('tall');

    fireEvent.click(tab('走行環境'));

    expect(screen.getByRole('button', { name: '走行環境を始める' })).toBeEnabled();
    expect(workbench).toHaveClass('tall');
  });

  it('sends the inspected topic to the injector', () => {
    setup(TOPICS[0]);

    fireEvent.click(screen.getByRole('button', { name: 'このトピックに送信' }));

    expect(tab('トピック送信')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('combobox', { name: 'トピック名' })).toHaveValue('/motors/main/cmd_vel');
    expect(screen.getByRole('combobox', { name: 'メッセージ型' })).toHaveValue('geometry_msgs/msg/Twist');
  });

  it('has tabs for calling services and for parameters', () => {
    setup();

    fireEvent.click(tab('サービス呼び出し'));
    expect(tab('サービス呼び出し')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('combobox', { name: 'サービス' })).toHaveDisplayValue('選択してください');
    expect(screen.getByRole('option', { name: '/device_manager/list_devices' })).toBeInTheDocument();

    fireEvent.click(tab('パラメータ'));
    expect(tab('パラメータ')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('option', { name: '/sensors/front' })).toBeInTheDocument();
  });

  it('keeps the service panel mounted while another tab is shown', () => {
    setup();
    fireEvent.click(tab('サービス呼び出し'));
    fireEvent.change(screen.getByRole('combobox', { name: 'サービス' }), {
      target: { value: '/device_manager/list_devices' },
    });
    fireEvent.click(tab('パラメータ'));
    fireEvent.click(tab('サービス呼び出し'));

    expect(screen.getByRole('combobox', { name: 'サービス' })).toHaveValue('/device_manager/list_devices');
  });

  it('has a console tab for running commands in the container', () => {
    setup();

    fireEvent.click(tab('コンソール'));

    expect(tab('コンソール')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('combobox', { name: 'コマンド' })).toBeInTheDocument();
  });

  it('has a tab for sending a goal to an action in the graph', () => {
    const { client } = setup();

    fireEvent.click(tab('アクション'));
    expect(tab('アクション')).toHaveAttribute('aria-selected', 'true');
    fireEvent.change(screen.getByRole('combobox', { name: 'アクション' }), { target: { value: '/servos/arm/move' } });
    fireEvent.click(screen.getByRole('button', { name: 'ゴールを送る' }));

    expect(client.goals[0]).toMatchObject({ action: '/servos/arm/move', goal: { angle: 30, speed: 30 } });
  });

  it('has a tab for the coordinate frames on /tf', () => {
    const { client } = setup();

    fireEvent.click(tab('座標系 (tf)'));

    expect(tab('座標系 (tf)')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText(/座標系はまだ流れていません/)).toBeVisible();
    expect(client.subscriberCount('/tf')).toBe(1);
  });

  it('has a tab with a timeline of the nodes', () => {
    setup();

    fireEvent.click(tab('タイムライン'));

    expect(tab('タイムライン')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('list', { name: 'できごと' })).toHaveTextContent('/device_manager');
  });

  it('has a launch tab next to the timeline', () => {
    setup();

    fireEvent.click(tab('launch'));

    expect(tab('launch')).toHaveAttribute('aria-selected', 'true');
    const names = screen.getAllByRole('tab').map((t) => t.textContent);
    expect(names.indexOf('launch')).toBe(names.indexOf('タイムライン') + 1);
    // Outside the KaiRos app (as here) there is no container to read from.
    expect(screen.getByText('launch の表示は KaiRos アプリの中でだけ使えます。')).toBeVisible();
  });

  it('has a tab for writing and running a node of one\'s own', () => {
    setup();

    fireEvent.click(tab('ノード作成'));

    expect(tab('ノード作成')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('textbox', { name: 'コード' })).toBeVisible();
  });
});
