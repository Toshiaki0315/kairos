// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { DeviceNames } from '../ros/devices';
import { FakeRosClient } from '../ros/testing/FakeRosClient';
import { ServiceConnectionLostError } from '../ros/types';
import { EmulatorPane } from './EmulatorPane';
import type { SetupFileApi, SetupMenuCommand, SetupOpenResult } from '../../electron/ipc';

type Devices = Pick<DeviceNames, 'sensors' | 'motors'> & Partial<DeviceNames>;

function setup(
  options: {
    connected?: boolean;
    devices?: Devices | null;
    client?: FakeRosClient;
    controller?: boolean;
    senders?: Record<string, string[]>;
    setupFiles?: SetupFileApi;
  } = {},
) {
  const client = options.client ?? new FakeRosClient();
  const connected = options.connected ?? true;
  client.state = connected ? 'connected' : 'disconnected';
  client.services.set('/device_manager/add_device', () => ({ success: true, message: 'added' }));
  client.services.set('/device_manager/remove_device', () => ({ success: true, message: 'removed' }));
  const onDevicesChanged = vi.fn();
  const devices = options.devices === undefined ? { sensors: ['front'], motors: ['main'] } : options.devices;
  const pane = (next: Devices | null, controller: boolean, senders?: Record<string, string[]>) => (
    <EmulatorPane
      client={client}
      connectionState={client.state}
      devices={next && { switches: [], leds: [], thermometers: [], lightSensors: [], ultrasonics: [], imus: [], lidars: [], gps: [], steppers: [], bldcMotors: [], linearActuators: [], diffDrives: [], colorSensors: [], converters: [], servos: [], buzzers: [], ...next }}
      controllerRunning={controller}
      senders={senders}
      onDevicesChanged={onDevicesChanged}
      setupFiles={options.setupFiles}
    />
  );
  const utils = render(pane(devices, options.controller ?? true, options.senders));
  const update = (
    next: Devices | null,
    controller = options.controller ?? true,
    senders = options.senders,
  ) => utils.rerender(pane(next, controller, senders));
  return { client, onDevicesChanged, update, ...utils };
}

const slider = (name: string) => screen.getByRole('slider', { name: `距離センサー ${name} の距離` });
const toggle = () => screen.getByRole('checkbox', { name: '安全制御' });
const motorCard = (name: string) => screen.getByRole('region', { name: `DC モーター ${name}` });
const ledCard = (name: string) => screen.getByRole('region', { name: `LED ${name}` });

describe('EmulatorPane', () => {
  it('disables the controls while ROS is not connected', () => {
    setup({ connected: false });
    expect(slider('front')).toBeDisabled();
    expect(toggle()).toBeDisabled();
    expect(screen.getByRole('button', { name: '追加' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '距離センサー front を削除' })).toBeDisabled();
  });

  describe('groups', () => {
    const all = {
      sensors: ['front'],
      motors: ['main'],
      switches: ['door'],
      leds: ['desk'],
      thermometers: ['room'],
      lightSensors: ['window'],
      ultrasonics: ['rear'],
      imus: ['body'],
      lidars: ['top'],
      gps: ['roof'],
      steppers: ['table'],
      bldcMotors: ['wheel'],
      linearActuators: ['lift'],
      diffDrives: ['rover'],
      colorSensors: ['eye'],
      converters: ['hot'],
      servos: ['arm'],
      buzzers: ['bell'],
    };
    const group = (title: string) => screen.getByRole('region', { name: title });
    const header = (title: string) => screen.getByRole('button', { name: new RegExp(`^${title}`) });
    const cardsIn = (title: string) =>
      within(group(title))
        .getAllByRole('region')
        .map((card) => card.getAttribute('aria-label'));

    it('lays the cards out in the order the data flows: senders, processors, receivers', () => {
      setup({ devices: all });

      expect(screen.getAllByRole('region').map((r) => r.getAttribute('aria-label')).filter((l) => l?.endsWith('側') || l === '加工する')).toEqual([
        '送る側',
        '加工する',
        '受ける側',
      ]);
      expect(cardsIn('送る側')).toEqual(['距離センサー front', '超音波距離センサー rear', 'IMU body', 'LiDAR top', 'GPS roof', '温度センサー room', '照度センサー window', 'カラーセンサー eye', 'スイッチ door']);
      expect(cardsIn('加工する')).toEqual(['安全制御', '変換ノード hot']);
      expect(cardsIn('受ける側')).toEqual(['DC モーター main', 'サーボ arm', 'ステッピングモーター table', 'BLDC モーター wheel', 'リニアアクチュエーター lift', '差動二輪 rover', 'LED desk', 'ブザー bell']);
    });

    it('says how many cards each group holds', () => {
      setup({ devices: { ...all, sensors: ['front', 'rear'] } });

      expect(header('送る側')).toHaveTextContent('10 台');
      expect(header('加工する')).toHaveTextContent('2 台');
      expect(header('受ける側')).toHaveTextContent('8 台');
    });

    it('folds a group away and opens it again, keeping what its cards show', () => {
      const { client } = setup({ devices: all });
      act(() => client.emit('/leds/desk/on', { data: true }));
      expect(header('受ける側')).toHaveAttribute('aria-expanded', 'true');

      fireEvent.click(header('受ける側'));
      expect(header('受ける側')).toHaveAttribute('aria-expanded', 'false');
      expect(screen.queryByRole('region', { name: 'LED desk' })).not.toBeInTheDocument();
      expect(slider('front')).toBeVisible();

      fireEvent.click(header('受ける側'));
      expect(within(ledCard('desk')).getByTestId('led-state')).toHaveTextContent('点灯');
    });

    it('leaves out a group that has no devices', () => {
      setup({ devices: { sensors: [], motors: ['main'] } });

      expect(screen.queryByRole('region', { name: '送る側' })).not.toBeInTheDocument();
      expect(group('加工する')).toBeInTheDocument();
      expect(group('受ける側')).toBeInTheDocument();
    });

    it('shows no groups until the devices have been read', () => {
      setup({ devices: null });

      expect(screen.queryByRole('region', { name: '加工する' })).not.toBeInTheDocument();
    });
  });

  it('shows a card for every sensor and motor', () => {
    setup({ devices: { sensors: ['front', 'rear'], motors: ['left', 'right'] } });
    expect(slider('front')).toBeInTheDocument();
    expect(slider('rear')).toBeInTheDocument();
    expect(motorCard('left')).toBeInTheDocument();
    expect(motorCard('right')).toBeInTheDocument();
  });

  it('tells a differential drive base who else sends to its input, so it leaves the driving to them', () => {
    const rover = { sensors: [], motors: [], diffDrives: ['rover'] };
    const { update } = setup({ devices: rover, senders: {} });
    const forward = () => screen.getByRole('slider', { name: '差動二輪 rover の前進の速さ' });
    expect(forward()).toBeEnabled();

    update(rover, true, { '/diff_drives/rover/cmd_vel': ['/safety_controller'] });

    expect(forward()).toBeDisabled();
  });

  it('tells the user to wait while the device list is unknown', () => {
    setup({ devices: null });
    expect(screen.getByText(/デバイスを読み込んでいます/)).toBeInTheDocument();
  });

  it('loads the current parameters when connected', async () => {
    const client = new FakeRosClient();
    client.params.set('/sensors/front:distance', 30);
    client.params.set('safety_controller:enabled', false);

    setup({ client });

    await waitFor(() => expect(slider('front')).toHaveValue('30'));
    expect(toggle()).not.toBeChecked();
  });

  it('groups the kinds of device in the add form: motors, sensors, then the others', () => {
    setup();
    const select = screen.getByRole('combobox', { name: '種類' });
    const groups = Array.from(select.querySelectorAll('optgroup')).map((group) => [
      group.label,
      Array.from(group.querySelectorAll('option')).map((o) => o.textContent),
    ]);
    expect(groups).toEqual([
      ['モーター', ['DC モーター', 'サーボ', 'ステッピングモーター', 'BLDC モーター', 'リニアアクチュエーター', '差動二輪']],
      ['センサー', ['距離センサー', '超音波距離センサー', 'IMU', 'LiDAR', 'GPS', '温度センサー', '照度センサー', 'カラーセンサー']],
      ['その他', ['スイッチ', 'LED', 'ブザー', '変換ノード']],
    ]);
    // Every option is in a group, and the distance sensor is still the one chosen at first.
    expect(select.querySelectorAll('option')).toHaveLength(18);
    expect(select).toHaveValue('sensor');
    expect(screen.getByText('距離センサー・超音波距離センサー・IMU・LiDAR・GPS・温度センサー・照度センサー・カラーセンサー・スイッチ')).toBeInTheDocument();
    expect(screen.getByText('DC モーター・サーボ・ステッピングモーター・BLDC モーター・リニアアクチュエーター・差動二輪・LED・ブザー')).toBeInTheDocument();
  });

  it.each([
    ['switch', 'スイッチ'],
    ['led', 'LED'],
    ['thermometer', '温度センサー'],
    ['light_sensor', '照度センサー'],
    ['ultrasonic', '超音波距離センサー'],
    ['imu', 'IMU'],
    ['lidar', 'LiDAR'],
    ['gps', 'GPS'],
    ['stepper', 'ステッピングモーター'],
    ['bldc_motor', 'BLDC モーター'],
    ['linear_actuator', 'リニアアクチュエーター'],
    ['diff_drive', '差動二輪'],
    ['color_sensor', 'カラーセンサー'],
    ['converter', '変換ノード'],
    ['servo', 'サーボ'],
    ['buzzer', 'ブザー'],
  ])('adds a %s and removes it through the device manager', async (kind, label) => {
    const { client, onDevicesChanged, update } = setup({ devices: { sensors: [], motors: [] } });

    fireEvent.change(screen.getByRole('combobox', { name: '種類' }), { target: { value: kind } });
    fireEvent.change(screen.getByRole('textbox', { name: '名前' }), { target: { value: 'x1' } });
    fireEvent.click(screen.getByRole('button', { name: '追加' }));
    await waitFor(() => expect(onDevicesChanged).toHaveBeenCalledTimes(1));
    expect(client.callService).toHaveBeenCalledWith('/device_manager/add_device', 'kairos_interfaces/srv/AddDevice', {
      kind,
      name: 'x1',
    });

    const group = {
      switch: 'switches',
      led: 'leds',
      thermometer: 'thermometers',
      light_sensor: 'lightSensors',
      ultrasonic: 'ultrasonics',
      imu: 'imus',
      lidar: 'lidars',
      gps: 'gps',
      stepper: 'steppers',
      bldc_motor: 'bldcMotors',
      linear_actuator: 'linearActuators',
      diff_drive: 'diffDrives',
      color_sensor: 'colorSensors',
      converter: 'converters',
      servo: 'servos',
      buzzer: 'buzzers',
    }[kind];
    update({ sensors: [], motors: [], [group!]: ['x1'] });
    fireEvent.click(screen.getByRole('button', { name: `${label} x1 を削除` }));
    await waitFor(() => expect(onDevicesChanged).toHaveBeenCalledTimes(2));
    expect(client.callService).toHaveBeenCalledWith(
      '/device_manager/remove_device',
      'kairos_interfaces/srv/RemoveDevice',
      { kind, name: 'x1' },
    );
  });

  it('adds a device through the device manager', async () => {
    const { client, onDevicesChanged } = setup();

    fireEvent.change(screen.getByRole('combobox', { name: '種類' }), { target: { value: 'motor' } });
    fireEvent.change(screen.getByRole('textbox', { name: '名前' }), { target: { value: 'left' } });
    fireEvent.click(screen.getByRole('button', { name: '追加' }));

    await waitFor(() => expect(onDevicesChanged).toHaveBeenCalled());
    expect(client.callService).toHaveBeenCalledWith(
      '/device_manager/add_device',
      'kairos_interfaces/srv/AddDevice',
      { kind: 'motor', name: 'left' },
    );
    expect(screen.getByRole('textbox', { name: '名前' })).toHaveValue('');
  });

  it('shows why a device could not be added', async () => {
    const { client, onDevicesChanged } = setup();
    client.services.set('/device_manager/add_device', () => ({ success: false, message: 'sensor "front" already exists' }));

    fireEvent.change(screen.getByRole('textbox', { name: '名前' }), { target: { value: 'front' } });
    fireEvent.click(screen.getByRole('button', { name: '追加' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('sensor "front" already exists');
    expect(onDevicesChanged).not.toHaveBeenCalled();
  });

  it('does not send an empty name', () => {
    const { client } = setup();

    fireEvent.click(screen.getByRole('button', { name: '追加' }));

    expect(client.callService).not.toHaveBeenCalled();
  });

  it('removes a device through the device manager', async () => {
    const { client, onDevicesChanged } = setup();

    fireEvent.click(screen.getByRole('button', { name: 'DC モーター main を削除' }));

    await waitFor(() => expect(onDevicesChanged).toHaveBeenCalled());
    expect(client.callService).toHaveBeenCalledWith(
      '/device_manager/remove_device',
      'kairos_interfaces/srv/RemoveDevice',
      { kind: 'motor', name: 'main' },
    );
  });

  it('shows an error when the node rejects a parameter', async () => {
    const { client } = setup();
    client.failSetParameterWith = 'out of range';

    fireEvent.change(slider('front'), { target: { value: '99' } });

    expect(await screen.findByRole('alert')).toHaveTextContent('out of range');
  });

  it('drops the subscriptions of removed devices and of everything on unmount', () => {
    const { client, update, unmount } = setup({ devices: { sensors: ['front', 'rear'], motors: ['main'] } });
    expect(client.subscriberCount('/sensors/rear/distance')).toBe(1);

    update({ sensors: ['front'], motors: ['main'] });
    expect(client.subscriberCount('/sensors/rear/distance')).toBe(0);
    expect(client.subscriberCount('/sensors/front/distance')).toBe(1);

    unmount();
    expect(client.subscriberCount('/sensors/front/distance')).toBe(0);
    expect(client.subscriberCount('/motors/main/cmd_vel')).toBe(0);
  });

  it('kills and restarts the safety controller', async () => {
    const { client, onDevicesChanged, update } = setup();

    fireEvent.click(screen.getByRole('button', { name: '安全制御を停止' }));

    await waitFor(() => expect(onDevicesChanged).toHaveBeenCalled());
    expect(client.callService).toHaveBeenCalledWith(
      '/device_manager/remove_device',
      'kairos_interfaces/srv/RemoveDevice',
      { kind: 'controller', name: 'safety_controller' },
    );

    update({ sensors: ['front'], motors: ['main'] }, false);
    expect(screen.queryByRole('checkbox', { name: '安全制御' })).not.toBeInTheDocument();
    expect(screen.getByText(/停止中/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '安全制御を起動' }));
    await waitFor(() =>
      expect(client.callService).toHaveBeenCalledWith(
        '/device_manager/add_device',
        'kairos_interfaces/srv/AddDevice',
        { kind: 'controller', name: 'safety_controller' },
      ),
    );
  });

});

describe('saving and loading the setup', () => {
  // The file menu sends its commands here; the last listener the pane subscribed stands for it.
  let menuListener: ((command: SetupMenuCommand) => void) | null = null;
  // A file dropped on the window comes here, already read by the main process.
  let dropListener: ((opened: SetupOpenResult) => void) | null = null;
  const drop = (opened: SetupOpenResult) => act(() => dropListener?.(opened));
  const unsubscribe = vi.fn();
  const menu = (command: SetupMenuCommand) => act(() => menuListener?.(command));
  const saveFromMenu = () => menu({ type: 'save' });
  const openFromMenu = () => menu({ type: 'open' });

  function files(
    open: SetupFileApi['open'] = vi.fn(async () => ({ ok: false as const, canceled: true as const })),
    openRecent: SetupFileApi['openRecent'] = vi.fn(async () => ({ ok: false as const, error: 'not on the list' })),
  ) {
    menuListener = null;
    dropListener = null;
    return {
      save: vi.fn(async (_text: string) => ({ ok: true as const, path: '/docs/lab.json' })),
      open,
      openRecent,
      onMenu: vi.fn((listener: (command: SetupMenuCommand) => void) => {
        menuListener = listener;
        return unsubscribe;
      }),
      onDropped: vi.fn((listener: (opened: SetupOpenResult) => void) => {
        dropListener = listener;
        return unsubscribe;
      }),
    } satisfies SetupFileApi;
  }

  function serve(client: FakeRosClient, node: string, parameters: Record<string, number | string | boolean>) {
    client.services.set(`${node}/list_parameters`, () => ({ result: { names: Object.keys(parameters) } }));
    client.services.set(`${node}/get_parameters`, (request) => ({
      values: (request.names as string[]).map((name) => {
        const v = parameters[name];
        if (typeof v === 'number') return { type: 3, double_value: v };
        if (typeof v === 'boolean') return { type: 1, bool_value: v };
        return { type: 4, string_value: v };
      }),
    }));
  }

  it('leaves saving and opening to the file menu, and stops listening to it when it goes', () => {
    const setupFiles = files();
    const { unmount } = setup({ setupFiles });

    expect(setupFiles.onMenu).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: /組み合わせ/ })).not.toBeInTheDocument();
    unmount();
    expect(unsubscribe).toHaveBeenCalled();
  });

  it('says to connect first when the menu is used before ROS is there', async () => {
    const setupFiles = files();
    const { client } = setup({ connected: false, devices: null, setupFiles });

    await saveFromMenu();
    await menu({ type: 'sample', id: 'car' });

    expect(screen.getByRole('alert')).toHaveTextContent('ROS 2 につながってから使ってください');
    expect(setupFiles.save).not.toHaveBeenCalled();
    expect(client.callService).not.toHaveBeenCalled();
  });

  it('opens a sample in place of the devices running, and says what the robot is', async () => {
    const { client, onDevicesChanged } = setup({ setupFiles: files() });

    await menu({ type: 'sample', id: 'car' });

    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent('サンプル「自動運転車」を読み込みました（デバイス 8 台）'),
    );
    expect(screen.getByText(/二輪の車体を安全制御が走らせ/)).toBeInTheDocument();
    const calls = client.callService.mock.calls.map(([service, , request]) => [service, request]);
    expect(calls.slice(0, 3).map(([service]) => service)).toEqual(Array(3).fill('/device_manager/remove_device'));
    expect(calls).toContainEqual(['/device_manager/add_device', { kind: 'diff_drive', name: 'base' }]);
    expect(client.params.get('/converters/brake:output_topic')).toBe('/leds/brake/on');
    // The controller finds the diff drive itself, so the sample does not wire it in.
    expect(client.params.has('/safety_controller:extra_motor_topics')).toBe(false);
    expect(onDevicesChanged).toHaveBeenCalled();
  });

  it('drops the cards of the devices the load removed at once, without waiting for the graph', async () => {
    // Left there, they would read the parameters of nodes that are gone and report it as errors.
    const { update } = setup({ setupFiles: files() });

    await menu({ type: 'sample', id: 'arm' });

    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('アームロボット'));
    expect(screen.queryByRole('region', { name: '距離センサー front' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'DC モーター main' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '安全制御を起動' })).toBeInTheDocument();

    // Once the graph has caught up, a device of the same name is shown again when it comes back.
    update({ sensors: ['hand'], motors: [] }, false);
    update({ sensors: ['hand', 'front'], motors: [] }, false);
    expect(screen.getByRole('region', { name: '距離センサー front' })).toBeInTheDocument();
  });

  it('keeps the card of a device the load could not remove, since it is still running', async () => {
    const { client } = setup({ setupFiles: files() });
    client.services.set('/device_manager/remove_device', ({ name }) =>
      name === 'front' ? { success: false, message: 'front is busy' } : { success: true, message: 'removed' },
    );

    await menu({ type: 'sample', id: 'arm' });

    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('sensor front を削除できません'));
    expect(screen.getByRole('region', { name: '距離センサー front' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'DC モーター main' })).not.toBeInTheDocument();
  });

  it('stops a load whose connection ends, and loads again once asked', async () => {
    const { client } = setup({ setupFiles: files() });
    client.services.set('/device_manager/remove_device', () => {
      throw new ServiceConnectionLostError('/device_manager/remove_device');
    });

    await menu({ type: 'sample', id: 'arm' });

    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('接続が切れたため、読み込みを途中でやめました'));
    expect(screen.queryByText('処理中…')).not.toBeInTheDocument();
    expect(client.callService).toHaveBeenCalledTimes(1);

    client.services.set('/device_manager/remove_device', () => ({ success: true, message: 'removed' }));
    await menu({ type: 'sample', id: 'arm' });
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('アームロボット'));
  });

  it('says so when the menu names a sample it does not have', async () => {
    const { client } = setup({ setupFiles: files() });

    await menu({ type: 'sample', id: 'submarine' });

    expect(screen.getByRole('alert')).toHaveTextContent('サンプル submarine はありません');
    expect(client.callService).not.toHaveBeenCalled();
  });

  it('saves the devices running now with their parameters to the file the user picks', async () => {
    const client = new FakeRosClient();
    serve(client, '/sensors/front', { distance: 35, topic: '~/distance' });
    serve(client, '/motors/main', { topic: '~/cmd_vel', cmd_timeout: 0.5 });
    serve(client, '/safety_controller', { enabled: true, threshold: 20 });
    const setupFiles = files();
    setup({ client, setupFiles });

    await saveFromMenu();

    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('保存しました: lab.json（デバイス 3 台）'));
    const saved = JSON.parse(setupFiles.save.mock.calls[0][0]);
    expect(saved).toEqual({
      format: 'kairos-setup',
      version: 1,
      devices: [
        { kind: 'sensor', name: 'front', parameters: { distance: 35, topic: '~/distance' } },
        { kind: 'motor', name: 'main', parameters: { topic: '~/cmd_vel', cmd_timeout: 0.5 } },
        { kind: 'controller', name: 'safety_controller', parameters: { enabled: true, threshold: 20 } },
      ],
    });
  });

  it('replaces the devices with those of the file it opens, and sets their parameters', async () => {
    const text = JSON.stringify({
      format: 'kairos-setup',
      version: 1,
      devices: [{ kind: 'led', name: 'desk', parameters: { color: 'green' } }],
    });
    const { client, onDevicesChanged } = setup({
      setupFiles: files(vi.fn(async () => ({ ok: true as const, path: '/docs/lab.json', text }))),
    });

    await openFromMenu();

    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('読み込みました: lab.json（デバイス 1 台）'));
    const calls = client.callService.mock.calls.map(([service, , request]) => [service, request]);
    expect(calls).toEqual([
      ['/device_manager/remove_device', { kind: 'sensor', name: 'front' }],
      ['/device_manager/remove_device', { kind: 'motor', name: 'main' }],
      ['/device_manager/remove_device', { kind: 'controller', name: 'safety_controller' }],
      ['/device_manager/add_device', { kind: 'led', name: 'desk' }],
    ]);
    expect(client.params.get('/leds/desk:color')).toBe('green');
    expect(onDevicesChanged).toHaveBeenCalled();
  });

  it('opens a setup used recently from the menu, without asking for the file', async () => {
    const text = JSON.stringify({
      format: 'kairos-setup',
      version: 1,
      devices: [{ kind: 'led', name: 'desk', parameters: { color: 'green' } }],
    });
    const openRecent = vi.fn(async (path: string) => ({ ok: true as const, path, text }));
    const setupFiles = files(undefined, openRecent);
    const { client } = setup({ setupFiles });

    await menu({ type: 'recent', path: '/docs/lab.json' });

    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('読み込みました: lab.json（デバイス 1 台）'));
    expect(openRecent).toHaveBeenCalledWith('/docs/lab.json');
    expect(setupFiles.open).not.toHaveBeenCalled();
    expect(client.params.get('/leds/desk:color')).toBe('green');
  });

  it('says why a setup used recently could not be opened', async () => {
    setup({ setupFiles: files(undefined, vi.fn(async () => ({ ok: false as const, error: 'ENOENT（一覧から外しました）' }))) });

    await menu({ type: 'recent', path: '/docs/gone.json' });

    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('読み込めません: ENOENT（一覧から外しました）'));
  });

  it('loads a setup file dropped on the window', async () => {
    const text = JSON.stringify({
      format: 'kairos-setup',
      version: 1,
      devices: [{ kind: 'led', name: 'desk', parameters: { color: 'green' } }],
    });
    const { client } = setup({ setupFiles: files() });

    await drop({ ok: true, path: '/docs/dropped.json', text });

    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('読み込みました: dropped.json（デバイス 1 台）'));
    expect(client.params.get('/leds/desk:color')).toBe('green');
  });

  it('says why a dropped file could not be loaded', async () => {
    const { client } = setup({ setupFiles: files() });

    await drop({ ok: false, error: '大きすぎるファイルです（1 MB まで）' });
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('読み込めません: 大きすぎるファイルです（1 MB まで）'));

    await drop({ ok: true, path: '/docs/notes.json', text: '{"name":"x"}' });
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('読み込めません: KaiRos の組み合わせのファイルではありません'),
    );
    expect(client.callService).not.toHaveBeenCalled();
  });

  it('has the cards read their parameters again once the setup is loaded', async () => {
    // The device of the file is already in the graph, so its card has read its parameters before
    // the load sets them.
    const text = JSON.stringify({
      format: 'kairos-setup',
      version: 1,
      devices: [{ kind: 'led', name: 'desk', parameters: { topic: '/switches/door/pressed' } }],
    });
    const { client } = setup({
      devices: { sensors: [], motors: [], leds: ['desk'] },
      controller: false,
      setupFiles: files(vi.fn(async () => ({ ok: true as const, path: '/docs/lab.json', text }))),
    });
    client.params.set('/leds/desk:topic', '~/on');
    await waitFor(() => expect(within(ledCard('desk')).getByText('/leds/desk/on')).toBeInTheDocument());

    await openFromMenu();

    await waitFor(() => expect(within(ledCard('desk')).getByText('/switches/door/pressed')).toBeInTheDocument());
  });

  it('touches nothing when the file is not a setup, and says why', async () => {
    const { client } = setup({
      setupFiles: files(vi.fn(async () => ({ ok: true as const, path: '/docs/other.json', text: '{"name":"x"}' }))),
    });

    await openFromMenu();

    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('読み込めません: KaiRos の組み合わせのファイルではありません'),
    );
    expect(client.callService).not.toHaveBeenCalled();
  });

  it('says what it could not load, and loads the rest', async () => {
    const text = JSON.stringify({
      format: 'kairos-setup',
      version: 1,
      devices: [
        { kind: 'led', name: 'desk', parameters: {} },
        { kind: 'led', name: 'hall', parameters: {} },
      ],
    });
    const { client } = setup({
      devices: { sensors: [], motors: [] },
      controller: false,
      setupFiles: files(vi.fn(async () => ({ ok: true as const, path: '/docs/lab.json', text }))),
    });
    client.services.set('/device_manager/add_device', ({ name }) =>
      name === 'hall' ? { success: false, message: 'too many leds' } : { success: true, message: '' },
    );

    await openFromMenu();

    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('led hall を追加できません: too many leds'));
    expect(screen.getByRole('status')).toHaveTextContent('読み込みました: lab.json（デバイス 1 台）');
  });

  it('does nothing when the dialog is canceled', async () => {
    const setupFiles = files();
    const { client } = setup({ setupFiles });

    await openFromMenu();

    await waitFor(() => expect(setupFiles.open).toHaveBeenCalled());
    expect(client.callService).not.toHaveBeenCalled();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});
