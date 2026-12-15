// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { DeviceNames } from '../ros/devices';
import { FakeRosClient } from '../ros/testing/FakeRosClient';
import { setDeviceTopic } from '../ros/wiring';
import { EmulatorPane } from './EmulatorPane';
import type { SetupFileApi, SetupMenuCommand, SetupOpenResult } from '../../electron/ipc';

const TWIST = (x: number) => ({ linear: { x, y: 0, z: 0 }, angular: { x: 0, y: 0, z: 0 } });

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
const switchCard = (name: string) => screen.getByRole('region', { name: `スイッチ ${name}` });
const ledCard = (name: string) => screen.getByRole('region', { name: `LED ${name}` });
const colorSensorCard = (name: string) => screen.getByRole('region', { name: `カラーセンサー ${name}` });
const thermometerCard = (name: string) => screen.getByRole('region', { name: `温度センサー ${name}` });
const lightSensorCard = (name: string) => screen.getByRole('region', { name: `照度センサー ${name}` });
const ultrasonicCard = (name: string) => screen.getByRole('region', { name: `超音波距離センサー ${name}` });
const imuCard = (name: string) => screen.getByRole('region', { name: `IMU ${name}` });
const lidarCard = (name: string) => screen.getByRole('region', { name: `LiDAR ${name}` });
const gpsCard = (name: string) => screen.getByRole('region', { name: `GPS ${name}` });
const stepperCard = (name: string) => screen.getByRole('region', { name: `ステッピングモーター ${name}` });
const bldcCard = (name: string) => screen.getByRole('region', { name: `BLDC モーター ${name}` });
const actuatorCard = (name: string) => screen.getByRole('region', { name: `リニアアクチュエーター ${name}` });
const diffDriveCard = (name: string) => screen.getByRole('region', { name: `差動二輪 ${name}` });
const converterCard = (name: string) => screen.getByRole('region', { name: `変換ノード ${name}` });
const servoCard = (name: string) => screen.getByRole('region', { name: `サーボ ${name}` });
const buzzerCard = (name: string) => screen.getByRole('region', { name: `ブザー ${name}` });

describe('EmulatorPane', () => {
  it('disables the controls while ROS is not connected', () => {
    setup({ connected: false });
    expect(slider('front')).toBeDisabled();
    expect(toggle()).toBeDisabled();
    expect(screen.getByRole('button', { name: '追加' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '距離センサー front を削除' })).toBeDisabled();
  });

  it('follows an input that was rewired from somewhere else, such as a line drawn in the graph', async () => {
    const { client } = setup({ devices: { sensors: [], motors: [], leds: ['desk'], switches: ['door'] } });
    const state = within(ledCard('desk')).getByTestId('led-state');

    await act(() => setDeviceTopic(client, '/leds/desk', 'topic', '/switches/door/pressed'));
    act(() => client.emit('/switches/door/pressed', { data: true }));

    expect(state).toHaveTextContent('点灯');
    expect(within(ledCard('desk')).getByText('/switches/door/pressed')).toBeInTheDocument();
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

  it('sets the distance parameter of the sensor whose slider moves', async () => {
    const { client } = setup({ devices: { sensors: ['front', 'rear'], motors: [] } });

    fireEvent.change(slider('rear'), { target: { value: '15' } });

    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith('/sensors/rear', 'distance', 15));
  });

  it('toggles the safety controller enabled parameter', async () => {
    const { client } = setup();
    await waitFor(() => expect(toggle()).toBeChecked());

    fireEvent.click(toggle());

    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith('safety_controller', 'enabled', false));
  });

  it('shows the distance each sensor publishes', () => {
    const { client } = setup({ devices: { sensors: ['front', 'rear'], motors: [] } });

    act(() => client.emit('/sensors/rear/distance', { data: 25 }));

    expect(screen.getByTestId('measured-distance-rear')).toHaveTextContent('25.0 cm');
    expect(screen.getByTestId('measured-distance-front')).toHaveTextContent('—');
  });

  it('shows the command each motor receives on its own topic', () => {
    const { client } = setup({ devices: { sensors: [], motors: ['left', 'right'] } });

    act(() => client.emit('/motors/left/cmd_vel', TWIST(0.5)));

    expect(within(motorCard('left')).getByTestId('motor-speed')).toHaveTextContent('linear.x = 0.50');
    expect(within(motorCard('left')).getByTestId('motor-motion')).toHaveTextContent('前進');
    expect(within(motorCard('right')).getByTestId('motor-speed')).toHaveTextContent('linear.x = 0.00');
  });

  it('shows the speed each motor reports it really turns at', () => {
    const { client } = setup({ devices: { sensors: [], motors: ['left', 'right'] } });
    expect(within(motorCard('left')).getByTestId('motor-actual-speed')).toHaveTextContent('実際の速度: —');

    act(() => client.emit('/motors/left/speed', { data: 0.3 }));

    expect(within(motorCard('left')).getByTestId('motor-actual-speed')).toHaveTextContent('実際の速度: 0.30');
    expect(within(motorCard('right')).getByTestId('motor-actual-speed')).toHaveTextContent('実際の速度: —');
  });

  it('presses and releases a switch through its pressed parameter', async () => {
    const { client } = setup({ devices: { sensors: [], motors: [], switches: ['door'] } });
    const button = within(switchCard('door')).getByRole('button', { name: 'スイッチ door を押す' });
    expect(button).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(button);
    await waitFor(() => expect(button).toHaveAttribute('aria-pressed', 'true'));
    expect(client.setParameter).toHaveBeenLastCalledWith('/switches/door', 'pressed', true);

    fireEvent.click(button);
    await waitFor(() => expect(button).toHaveAttribute('aria-pressed', 'false'));
    expect(client.setParameter).toHaveBeenLastCalledWith('/switches/door', 'pressed', false);
  });

  it('shows what a switch publishes on its own topic', () => {
    const { client } = setup({ devices: { sensors: [], motors: [], switches: ['door'] } });
    const state = within(switchCard('door')).getByTestId('switch-state');
    expect(state).toHaveTextContent('受信値: —');

    act(() => client.emit('/switches/door/pressed', { data: true }));

    expect(state).toHaveTextContent('受信値: true');
  });

  it('starts from the pressed parameter the switch already has', async () => {
    const client = new FakeRosClient();
    client.params.set('/switches/door:pressed', true);
    setup({ client, devices: { sensors: [], motors: [], switches: ['door'] } });

    const button = within(switchCard('door')).getByRole('button', { name: 'スイッチ door を押す' });
    await waitFor(() => expect(button).toHaveAttribute('aria-pressed', 'true'));
  });

  it('lights an LED while its input topic says true', () => {
    const { client } = setup({ devices: { sensors: [], motors: [], leds: ['desk'] } });
    const lamp = within(ledCard('desk')).getByTestId('led-state');
    expect(lamp).toHaveTextContent('消灯');

    act(() => client.emit('/leds/desk/on', { data: true }));
    expect(lamp).toHaveTextContent('点灯');

    act(() => client.emit('/leds/desk/on', { data: false }));
    expect(lamp).toHaveTextContent('消灯');
  });

  it('picks the color an LED lights up in, and lights the lamp in it', async () => {
    const { client } = setup({ devices: { sensors: [], motors: [], leds: ['desk'] } });
    const card = within(ledCard('desk'));
    const select = card.getByRole('combobox', { name: 'LED desk の色' });
    expect([...select.querySelectorAll('option')].map((o) => o.textContent)).toEqual(['赤', '青', '緑', '黄', 'オレンジ', '白']);
    expect(select).toHaveValue('red');

    fireEvent.change(select, { target: { value: 'blue' } });
    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith('/leds/desk', 'color', 'blue'));
    act(() => client.emit('/leds/desk/on', { data: true }));
    expect(card.getByTestId('led-lamp')).toHaveAttribute('data-color', 'blue');
    expect(card.getByTestId('led-state')).toHaveTextContent('点灯');
    expect(card.getByText('/leds/desk/light')).toBeInTheDocument();
  });

  it('starts the color of an LED from the one the node already has', async () => {
    const client = new FakeRosClient();
    client.params.set('/leds/desk:color', 'green');
    setup({ client, devices: { sensors: [], motors: [], leds: ['desk'] } });

    await waitFor(() => expect(screen.getByRole('combobox', { name: 'LED desk の色' })).toHaveValue('green'));
  });

  it('sets what a color sensor sees and shows the color and the name it sends', async () => {
    const { client } = setup({ devices: { sensors: [], motors: [], colorSensors: ['eye'] } });
    const card = within(colorSensorCard('eye'));
    const select = card.getByRole('combobox', { name: 'カラーセンサー eye の前にある物の色' });
    expect([...select.querySelectorAll('option')].map((o) => o.textContent)).toEqual([
      '赤',
      '青',
      '緑',
      '黄',
      'オレンジ',
      '白',
      '黒',
    ]);
    expect(select).toHaveValue('white');
    expect(card.getByTestId('measured-color-eye')).toHaveTextContent('—');
    expect(card.getByText('/color_sensors/eye/input')).toBeInTheDocument();
    expect(card.getByText('/color_sensors/eye/color')).toBeInTheDocument();

    fireEvent.change(select, { target: { value: 'orange' } });
    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith('/color_sensors/eye', 'color', 'orange'));

    act(() => {
      client.emit('/color_sensors/eye/color', { r: 1, g: 0.5, b: 0, a: 1 });
      client.emit('/color_sensors/eye/name', { data: 'orange' });
    });
    expect(card.getByTestId('measured-color-eye')).toHaveTextContent('オレンジ（orange）');
    expect(card.getByTestId('measured-rgb-eye')).toHaveTextContent('r 1.00・g 0.50・b 0.00');
  });

  it('wires a color sensor to the light of an LED', async () => {
    const { client } = setup({ devices: { sensors: [], motors: [], colorSensors: ['eye'] } });
    const card = within(colorSensorCard('eye'));
    fireEvent.click(card.getByRole('button', { name: 'カラーセンサー eye の入力トピックを変更' }));
    fireEvent.change(card.getByRole('textbox', { name: 'カラーセンサー eye の入力トピック' }), {
      target: { value: '/leds/desk/light' },
    });
    fireEvent.click(card.getByRole('button', { name: '適用' }));

    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith('/color_sensors/eye', 'topic', '/leds/desk/light'));
  });

  it('starts what a color sensor sees from the color the node already has', async () => {
    const client = new FakeRosClient();
    client.params.set('/color_sensors/eye:color', 'black');
    setup({ client, devices: { sensors: [], motors: [], colorSensors: ['eye'] } });

    await waitFor(() =>
      expect(screen.getByRole('combobox', { name: 'カラーセンサー eye の前にある物の色' })).toHaveValue('black'),
    );
  });

  it('remaps an LED onto a switch output', async () => {
    const { client } = setup({ devices: { sensors: [], motors: [], leds: ['desk'] } });
    const card = within(ledCard('desk'));
    fireEvent.click(card.getByRole('button', { name: 'LED desk の結線を変更' }));

    fireEvent.change(card.getByRole('textbox', { name: 'LED desk の入力トピック' }), {
      target: { value: '/switches/door/pressed' },
    });
    fireEvent.click(card.getByRole('button', { name: '適用' }));

    await waitFor(() => expect(client.subscriberCount('/switches/door/pressed')).toBe(1));
    expect(client.setParameter).toHaveBeenCalledWith('/leds/desk', 'topic', '/switches/door/pressed');
    act(() => client.emit('/switches/door/pressed', { data: true }));
    expect(card.getByTestId('led-state')).toHaveTextContent('点灯');
  });

  it('sets a thermometer through its temperature parameter and shows what it publishes', async () => {
    const { client } = setup({ devices: { sensors: [], motors: [], thermometers: ['room'] } });
    const card = within(thermometerCard('room'));
    expect(card.getByTestId('measured-temperature-room')).toHaveTextContent('—');

    fireEvent.change(card.getByRole('slider', { name: '温度センサー room の温度' }), { target: { value: '35' } });
    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith('/thermometers/room', 'temperature', 35));
    expect(card.getByText('35 °C')).toBeInTheDocument();

    act(() => client.emit('/thermometers/room/temperature', { data: 35 }));
    expect(card.getByTestId('measured-temperature-room')).toHaveTextContent('35.0 °C');
  });

  it('starts a thermometer slider from the temperature the node already has', async () => {
    const client = new FakeRosClient();
    client.params.set('/thermometers/room:temperature', -5);
    setup({ client, devices: { sensors: [], motors: [], thermometers: ['room'] } });

    await waitFor(() => expect(screen.getByRole('slider', { name: '温度センサー room の温度' })).toHaveValue('-5'));
  });

  it('sets a light sensor through its illuminance parameter and shows what it publishes', async () => {
    const { client } = setup({ devices: { sensors: [], motors: [], lightSensors: ['window'] } });
    const card = within(lightSensorCard('window'));
    expect(card.getByTestId('measured-illuminance-window')).toHaveTextContent('—');
    expect(card.getByText('/light_sensors/window/illuminance')).toBeInTheDocument();

    fireEvent.change(card.getByRole('slider', { name: '照度センサー window の明るさ' }), { target: { value: '80' } });
    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith('/light_sensors/window', 'illuminance', 80));
    expect(card.getByText('80 lx')).toBeInTheDocument();

    act(() => client.emit('/light_sensors/window/illuminance', { data: 80 }));
    expect(card.getByTestId('measured-illuminance-window')).toHaveTextContent('80 lx');
  });

  it('starts a light sensor slider from the illuminance the node already has', async () => {
    const client = new FakeRosClient();
    client.params.set('/light_sensors/window:illuminance', 120);
    setup({ client, devices: { sensors: [], motors: [], lightSensors: ['window'] } });

    await waitFor(() => expect(screen.getByRole('slider', { name: '照度センサー window の明るさ' })).toHaveValue('120'));
  });

  it('sets an ultrasonic sensor in metres and shows the Range it sends: the range and how it was measured', async () => {
    const { client } = setup({ devices: { sensors: [], motors: [], ultrasonics: ['front'] } });
    const card = within(ultrasonicCard('front'));
    expect(card.getByTestId('ultrasonic-range-front')).toHaveTextContent('—');
    expect(card.getByText('/ultrasonics/front/range')).toBeInTheDocument();

    // The slider is in cm, like the distance sensor's; the parameter is in m, like Range.
    fireEvent.change(card.getByRole('slider', { name: '超音波距離センサー front の距離' }), { target: { value: '35' } });
    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith('/ultrasonics/front', 'distance', 0.35));
    expect(card.getByText('35 cm')).toBeInTheDocument();

    act(() =>
      client.emit('/ultrasonics/front/range', {
        header: { stamp: { sec: 1, nanosec: 0 }, frame_id: 'front_ultrasonic' },
        radiation_type: 0,
        field_of_view: 0.2617994,
        min_range: 0.02,
        max_range: 4,
        range: 0.35,
      }),
    );
    expect(card.getByTestId('ultrasonic-range-front')).toHaveTextContent('0.350 m');
    expect(card.getByTestId('ultrasonic-how-front')).toHaveTextContent('超音波（ULTRASOUND）');
    expect(card.getByTestId('ultrasonic-how-front')).toHaveTextContent('0.02〜4.00 m');
    expect(card.getByTestId('ultrasonic-how-front')).toHaveTextContent('15°');
    expect(card.getByTestId('ultrasonic-how-front')).toHaveTextContent('front_ultrasonic');
  });

  it('says an ultrasonic range that rosbridge sent as null is out of what the sensor measures', () => {
    const { client } = setup({ devices: { sensors: [], motors: [], ultrasonics: ['front'] } });
    const card = within(ultrasonicCard('front'));

    // ROS sends ±inf outside min_range..max_range; JSON has no infinity, so rosbridge sends null.
    act(() =>
      client.emit('/ultrasonics/front/range', {
        header: { stamp: { sec: 1, nanosec: 0 }, frame_id: 'front_ultrasonic' },
        radiation_type: 0,
        field_of_view: 0.2617994,
        min_range: 0.02,
        max_range: 4,
        range: null,
      }),
    );
    expect(card.getByTestId('ultrasonic-range-front')).toHaveTextContent('範囲外');
    expect(card.getByText(/±inf/)).toBeInTheDocument();
  });

  it('tilts an IMU through its roll, pitch and yaw, and shows the Imu it sends', async () => {
    const { client } = setup({ devices: { sensors: [], motors: [], imus: ['body'] } });
    const card = within(imuCard('body'));
    expect(card.getByTestId('imu-attitude-body')).toHaveTextContent('—');
    expect(card.getByText('/imus/body/data')).toBeInTheDocument();

    fireEvent.change(card.getByRole('slider', { name: 'IMU body のロール' }), { target: { value: '30' } });
    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith('/imus/body', 'roll', 30));
    expect(card.getByText('30°')).toBeInTheDocument();
    fireEvent.change(card.getByRole('slider', { name: 'IMU body のピッチ' }), { target: { value: '-20' } });
    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith('/imus/body', 'pitch', -20));
    fireEvent.change(card.getByRole('slider', { name: 'IMU body のヨー' }), { target: { value: '90' } });
    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith('/imus/body', 'yaw', 90));

    const diagonal = (v: number) => [v, 0, 0, 0, v, 0, 0, 0, v];
    act(() =>
      client.emit('/imus/body/data', {
        header: { stamp: { sec: 1, nanosec: 0 }, frame_id: 'body_imu' },
        // Halfway through the turn: roll 30° and turning about x at 90°/s.
        orientation: { x: 0.2588, y: 0, z: 0, w: 0.9659 },
        orientation_covariance: diagonal(0.0012),
        angular_velocity: { x: 1.5708, y: 0, z: 0 },
        angular_velocity_covariance: diagonal(0.0004),
        linear_acceleration: { x: 0, y: 4.9033, z: 8.4927 },
        linear_acceleration_covariance: diagonal(0.01),
      }),
    );
    expect(card.getByTestId('imu-attitude-body')).toHaveTextContent('ロール 30.0°・ピッチ 0.0°・ヨー 0.0°');
    expect(card.getByTestId('imu-orientation-body')).toHaveTextContent('x 0.2588・y 0.0000・z 0.0000・w 0.9659');
    expect(card.getByTestId('imu-angular-body')).toHaveTextContent('x 1.57・y 0.00・z 0.00 rad/s');
    expect(card.getByTestId('imu-acceleration-body')).toHaveTextContent('x 0.00・y 4.90・z 8.49 m/s²');
    expect(card.getByTestId('imu-covariance-body')).toHaveTextContent('向き 0.0012・角速度 0.0004・加速度 0.0100');
    expect(card.getByTestId('imu-covariance-body')).toHaveTextContent('body_imu');
  });

  it('moves the obstacle a LiDAR sees, and draws the scan it sends as points', async () => {
    const { client } = setup({ devices: { sensors: [], motors: [], lidars: ['top'] } });
    const card = within(lidarCard('top'));
    expect(card.getByTestId('lidar-summary-top')).toHaveTextContent('—');
    expect(card.getByText('/lidars/top/scan')).toBeInTheDocument();

    fireEvent.change(card.getByRole('slider', { name: 'LiDAR top の障害物の向き' }), { target: { value: '90' } });
    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith('/lidars/top', 'obstacle_angle', 90));
    expect(card.getByText('90°')).toBeInTheDocument();
    fireEvent.change(card.getByRole('slider', { name: 'LiDAR top の障害物までの距離' }), { target: { value: '1.5' } });
    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith('/lidars/top', 'obstacle_distance', 1.5));
    expect(card.getByText('1.50 m')).toBeInTheDocument();

    // Four beams, 90° apart from -180°: behind, right, front, left. The left one is out of range.
    act(() =>
      client.emit('/lidars/top/scan', {
        header: { stamp: { sec: 1, nanosec: 0 }, frame_id: 'top_laser' },
        angle_min: -Math.PI,
        angle_max: Math.PI / 2,
        angle_increment: Math.PI / 2,
        time_increment: 0.025,
        scan_time: 0.1,
        range_min: 0.12,
        range_max: 3.5,
        ranges: [3, 2, 0.75, null],
        intensities: [],
      }),
    );
    expect(card.getByTestId('lidar-summary-top')).toHaveTextContent('4 本・角度の刻み 90.00°（1.5708 rad）');
    expect(card.getByTestId('lidar-summary-top')).toHaveTextContent('測れる距離 0.12〜3.50 m');
    expect(card.getByTestId('lidar-summary-top')).toHaveTextContent('範囲外 1 本');
    expect(card.getByTestId('lidar-summary-top')).toHaveTextContent('top_laser');
    expect(card.getByTestId('lidar-front-top')).toHaveTextContent('0.750 m');
    const drawing = card.getByRole('img', { name: 'LiDAR top が測った点' });
    expect(drawing.querySelectorAll('.scan-point')).toHaveLength(3);
  });

  it('places a GPS, picks its kind of fix, and shows the NavSatFix it sends', async () => {
    const { client } = setup({ devices: { sensors: [], motors: [], gps: ['roof'] } });
    const card = within(gpsCard('roof'));
    expect(card.getByTestId('gps-status-roof')).toHaveTextContent('—');
    expect(card.getByText('/gps/roof/fix')).toBeInTheDocument();

    fireEvent.change(card.getByRole('combobox', { name: 'GPS roof の測位の状態' }), { target: { value: 'gbas' } });
    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith('/gps/roof', 'fix', 'gbas'));

    fireEvent.change(card.getByRole('spinbutton', { name: 'GPS roof の緯度' }), { target: { value: '34.702485' } });
    fireEvent.change(card.getByRole('spinbutton', { name: 'GPS roof の経度' }), { target: { value: '135.495951' } });
    fireEvent.change(card.getByRole('spinbutton', { name: 'GPS roof の高度' }), { target: { value: '12.5' } });
    fireEvent.click(card.getByRole('button', { name: '位置を設定' }));
    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith('/gps/roof', 'latitude', 34.702485));
    expect(client.setParameter).toHaveBeenCalledWith('/gps/roof', 'longitude', 135.495951);
    expect(client.setParameter).toHaveBeenCalledWith('/gps/roof', 'altitude', 12.5);

    act(() =>
      client.emit('/gps/roof/fix', {
        header: { stamp: { sec: 1, nanosec: 0 }, frame_id: 'roof_gps' },
        status: { status: 2, service: 1 },
        latitude: 34.702485,
        longitude: 135.495951,
        altitude: 12.5,
        position_covariance: [0.0004, 0, 0, 0, 0.0004, 0, 0, 0, 0.0025],
        position_covariance_type: 2,
      }),
    );
    expect(card.getByTestId('gps-status-roof')).toHaveTextContent('地上局からの補強つき（GBAS_FIX）');
    expect(card.getByTestId('gps-position-roof')).toHaveTextContent('緯度 34.702485°・経度 135.495951°・高度 12.5 m');
    expect(card.getByTestId('gps-certainty-roof')).toHaveTextContent('水平 ±0.02 m・垂直 ±0.05 m（DIAGONAL_KNOWN）');
    expect(card.getByTestId('gps-certainty-roof')).toHaveTextContent('roof_gps');
  });

  it('says a GPS without a fix sent no position, which rosbridge turned from NaN into null', () => {
    const { client } = setup({ devices: { sensors: [], motors: [], gps: ['roof'] } });
    const card = within(gpsCard('roof'));

    act(() =>
      client.emit('/gps/roof/fix', {
        header: { stamp: { sec: 1, nanosec: 0 }, frame_id: 'roof_gps' },
        status: { status: -1, service: 1 },
        latitude: null,
        longitude: null,
        altitude: null,
        position_covariance: [0, 0, 0, 0, 0, 0, 0, 0, 0],
        position_covariance_type: 0,
      }),
    );
    expect(card.getByTestId('gps-status-roof')).toHaveTextContent('測位できていない（NO_FIX）');
    expect(card.getByTestId('gps-position-roof')).toHaveTextContent('位置なし（NaN → null）');
    expect(card.getByTestId('gps-certainty-roof')).toHaveTextContent('分からない（UNKNOWN）');
  });

  it('drives a differential drive base with a Twist it keeps sending, and stops it', async () => {
    const { client } = setup({ devices: { sensors: [], motors: [], diffDrives: ['rover'] } });
    const card = within(diffDriveCard('rover'));
    expect(card.getByTestId('diff-odom-rover')).toHaveTextContent('—');
    expect(card.getByText('/diff_drives/rover/cmd_vel')).toBeInTheDocument();
    expect(card.getByText('/diff_drives/rover/odom')).toBeInTheDocument();

    fireEvent.change(card.getByRole('slider', { name: '差動二輪 rover の前進の速さ' }), { target: { value: '0.2' } });
    fireEvent.change(card.getByRole('slider', { name: '差動二輪 rover の曲がる速さ' }), { target: { value: '0.5' } });
    const twist = { linear: { x: 0.2, y: 0, z: 0 }, angular: { x: 0, y: 0, z: 0.5 } };
    expect(client.published.at(-1)).toEqual({
      topic: '/diff_drives/rover/cmd_vel',
      messageType: 'geometry_msgs/msg/Twist',
      message: twist,
    });
    // Like a teleop, it keeps sending: the base stops when commands stop coming.
    const sent = client.published.length;
    await waitFor(() => expect(client.published.length).toBeGreaterThan(sent + 1));
    expect(client.published.at(-1)?.message).toEqual(twist);

    fireEvent.click(card.getByRole('button', { name: '差動二輪 rover を止める' }));
    expect(client.published.at(-1)?.message).toEqual({ linear: { x: 0, y: 0, z: 0 }, angular: { x: 0, y: 0, z: 0 } });
    expect(card.getByRole('slider', { name: '差動二輪 rover の前進の速さ' })).toHaveValue('0');
    const stopped = client.published.length;
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(client.published.length).toBe(stopped);
  });

  it('is no sender of a differential drive base any more soon after it was last driven by hand', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { client } = setup({ devices: { sensors: [], motors: [], diffDrives: ['rover'] } });
      const card = within(diffDriveCard('rover'));
      const input = '/diff_drives/rover/cmd_vel';
      expect(client.openPublishers.has(input)).toBe(false);

      fireEvent.change(card.getByRole('slider', { name: '差動二輪 rover の前進の速さ' }), { target: { value: '0.2' } });
      await act(() => vi.advanceTimersByTimeAsync(5000));
      expect(client.openPublishers.has(input)).toBe(true);

      fireEvent.click(card.getByRole('button', { name: '差動二輪 rover を止める' }));
      await act(() => vi.advanceTimersByTimeAsync(2100));
      expect(client.openPublishers.has(input)).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('leaves a differential drive base to another node while that sends to its input', async () => {
    const rover = { sensors: [], motors: [], diffDrives: ['rover'] };
    const { client, update } = setup({ devices: rover, senders: {} });
    const card = within(diffDriveCard('rover'));
    const forward = () => card.getByRole('slider', { name: '差動二輪 rover の前進の速さ' });
    fireEvent.change(forward(), { target: { value: '0.2' } });

    update(rover, true, { '/diff_drives/rover/cmd_vel': ['/safety_controller'] });

    expect(forward()).toBeDisabled();
    expect(forward()).toHaveValue('0');
    expect(card.getByRole('slider', { name: '差動二輪 rover の曲がる速さ' })).toBeDisabled();
    expect(card.getByRole('button', { name: '差動二輪 rover を止める' })).toBeDisabled();
    expect(card.getByText(/安全制御がこの入力トピックへ送っています/)).toBeInTheDocument();
    // The held command is no longer sent over the controller's.
    const sent = client.published.length;
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(client.published.length).toBe(sent);

    update(rover, false, { '/diff_drives/rover/cmd_vel': ['/my_stopper', '/rosbridge_websocket'] });
    expect(forward()).toBeDisabled();
    expect(card.getByText(/^\/my_stopperがこの入力トピックへ送っています/)).toBeInTheDocument();

    update(rover, false, { '/diff_drives/rover/cmd_vel': ['/rosbridge_websocket'] });
    expect(forward()).toBeEnabled();
    expect(card.queryByText(/安全制御がこの入力トピックへ送っています/)).not.toBeInTheDocument();
  });

  it('shows the odometry of a differential drive base next to where it really is', async () => {
    const { client } = setup({ devices: { sensors: [], motors: [], diffDrives: ['rover'] } });
    const card = within(diffDriveCard('rover'));
    const odometry = (x: number, y: number, yawDegrees: number) => {
      const half = (yawDegrees * Math.PI) / 360;
      return {
        header: { stamp: { sec: 1, nanosec: 0 }, frame_id: 'rover_odom' },
        child_frame_id: 'rover_base_link',
        pose: {
          pose: { position: { x, y, z: 0 }, orientation: { x: 0, y: 0, z: Math.sin(half), w: Math.cos(half) } },
          covariance: [],
        },
        twist: { twist: { linear: { x: 0.2, y: 0, z: 0 }, angular: { x: 0, y: 0, z: 0 } }, covariance: [] },
      };
    };

    act(() => client.emit('/diff_drives/rover/odom', odometry(1.0, 0, 0)));
    act(() => client.emit('/diff_drives/rover/ground_truth', odometry(0.96, -0.28, -16.26)));
    act(() =>
      client.emit('/diff_drives/rover/joint_states', {
        header: { stamp: { sec: 1, nanosec: 0 }, frame_id: '' },
        name: ['rover_left_wheel_joint', 'rover_right_wheel_joint'],
        position: [20, 20],
        velocity: [4, 4],
        effort: [],
      }),
    );
    expect(card.getByTestId('diff-odom-rover')).toHaveTextContent('x 1.000 m・y 0.000 m・向き 0.0°');
    expect(card.getByTestId('diff-truth-rover')).toHaveTextContent('x 0.960 m・y -0.280 m・向き -16.3°');
    expect(card.getByTestId('diff-error-rover')).toHaveTextContent('ずれ 0.283 m・向き 16.3°');
    expect(card.getByTestId('diff-twist-rover')).toHaveTextContent('前進 0.20 m/s・曲がる 0.00 rad/s');
    expect(card.getByTestId('diff-wheels-rover')).toHaveTextContent('左 4.00 rad/s・右 4.00 rad/s');
    expect(card.getByTestId('diff-frames-rover')).toHaveTextContent('rover_odom → rover_base_link');
    expect(card.getByRole('img', { name: '差動二輪 rover の走った跡' })).toBeInTheDocument();

    fireEvent.change(card.getByRole('slider', { name: '差動二輪 rover の右車輪の滑り' }), { target: { value: '20' } });
    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith('/diff_drives/rover', 'slip', 0.2));

    client.services.set('/diff_drives/rover/reset', () => ({ success: true, message: 'back at the origin' }));
    fireEvent.click(card.getByRole('button', { name: '差動二輪 rover の位置を戻す' }));
    await waitFor(() =>
      expect(client.callService).toHaveBeenCalledWith('/diff_drives/rover/reset', 'std_srvs/srv/Trigger', {}),
    );
  });

  it('drives a differential drive base on the topic it was rewired to, from the slip the node has', async () => {
    const client = new FakeRosClient();
    client.params.set('/diff_drives/rover:topic', '/my_cmd_vel');
    client.params.set('/diff_drives/rover:slip', 0.1);
    setup({ client, devices: { sensors: [], motors: [], diffDrives: ['rover'] } });
    const card = within(diffDriveCard('rover'));
    await waitFor(() => expect(card.getByText('/my_cmd_vel')).toBeInTheDocument());
    await waitFor(() => expect(card.getByRole('slider', { name: '差動二輪 rover の右車輪の滑り' })).toHaveValue('10'));

    fireEvent.change(card.getByRole('slider', { name: '差動二輪 rover の前進の速さ' }), { target: { value: '-0.3' } });
    expect(client.published.at(-1)).toMatchObject({ topic: '/my_cmd_vel', message: { linear: { x: -0.3 } } });
    fireEvent.click(card.getByRole('button', { name: '差動二輪 rover を止める' }));
  });

  it('slides a linear actuator rod and shows where it is and its frames', async () => {
    const { client } = setup({ devices: { sensors: [], motors: [], linearActuators: ['lift'] } });
    const card = within(actuatorCard('lift'));
    expect(card.getByTestId('linear-command-lift')).toHaveTextContent('—');
    expect(card.getByTestId('linear-position-lift')).toHaveTextContent('—');
    expect(card.getByText('/linear_actuators/lift/command')).toBeInTheDocument();
    expect(card.getByText('/linear_actuators/lift/joint_states')).toBeInTheDocument();

    fireEvent.change(card.getByRole('slider', { name: 'リニアアクチュエーター lift の目標位置' }), { target: { value: '42' } });
    expect(client.published.at(-1)).toEqual({
      topic: '/linear_actuators/lift/command',
      messageType: 'std_msgs/msg/Float64',
      message: { data: 0.042 },
    });
    fireEvent.click(card.getByRole('button', { name: 'リニアアクチュエーター lift を伸ばしきる' }));
    expect(client.published.at(-1)).toMatchObject({ message: { data: 0.1 } });
    expect(card.getByRole('slider', { name: 'リニアアクチュエーター lift の目標位置' })).toHaveValue('100');
    fireEvent.click(card.getByRole('button', { name: 'リニアアクチュエーター lift を縮めきる' }));
    expect(client.published.at(-1)).toMatchObject({ message: { data: 0 } });

    fireEvent.change(card.getByRole('slider', { name: 'リニアアクチュエーター lift の速さ' }), { target: { value: '50' } });
    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith('/linear_actuators/lift', 'speed', 0.05));

    act(() => client.emit('/linear_actuators/lift/command', { data: 0.06 }));
    act(() =>
      client.emit('/linear_actuators/lift/joint_states', {
        header: { stamp: { sec: 1, nanosec: 0 }, frame_id: '' },
        name: ['lift_joint'],
        position: [0.025],
        velocity: [0.02],
        effort: [],
      }),
    );
    expect(card.getByTestId('linear-command-lift')).toHaveTextContent('60.0 mm（0.0600 m）');
    expect(card.getByTestId('linear-position-lift')).toHaveTextContent('25.0 mm（0.0250 m）');
    expect(card.getByTestId('linear-gap-lift')).toHaveTextContent('目標まであと 35.0 mm');
    expect(card.getByTestId('linear-velocity-lift')).toHaveTextContent('20.0 mm/s（0.0200 m/s）・直動の関節 lift_joint');
    expect(card.getByTestId('linear-frames-lift')).toHaveTextContent('base → lift_body → lift_rod（x = 25.0 mm）');
    expect(card.getByRole('img', { name: 'リニアアクチュエーター lift のロッド' })).toBeInTheDocument();

    act(() =>
      client.emit('/linear_actuators/lift/joint_states', {
        header: { stamp: { sec: 3, nanosec: 0 }, frame_id: '' },
        name: ['lift_joint'],
        position: [0.06],
        velocity: [0],
        effort: [],
      }),
    );
    expect(card.getByTestId('linear-gap-lift')).toHaveTextContent('目標どおり');
  });

  it('commands a linear actuator on the topic it was rewired to, from the speed the node has', async () => {
    const client = new FakeRosClient();
    client.params.set('/linear_actuators/lift:topic', '/my_position');
    client.params.set('/linear_actuators/lift:speed', 0.08);
    setup({ client, devices: { sensors: [], motors: [], linearActuators: ['lift'] } });
    const card = within(actuatorCard('lift'));
    await waitFor(() => expect(card.getByText('/my_position')).toBeInTheDocument());
    // The card shows the new topic a moment before it sends there.
    await waitFor(() => expect(client.openPublishers).toContain('/my_position'));
    await waitFor(() => expect(card.getByRole('slider', { name: 'リニアアクチュエーター lift の速さ' })).toHaveValue('80'));

    fireEvent.change(card.getByRole('slider', { name: 'リニアアクチュエーター lift の目標位置' }), { target: { value: '10' } });
    expect(client.published.at(-1)).toEqual({ topic: '/my_position', messageType: 'std_msgs/msg/Float64', message: { data: 0.01 } });
  });

  it('commands a BLDC motor and shows the command next to the velocity it measures', async () => {
    const { client } = setup({ devices: { sensors: [], motors: [], bldcMotors: ['wheel'] } });
    const card = within(bldcCard('wheel'));
    expect(card.getByTestId('bldc-command-wheel')).toHaveTextContent('—');
    expect(card.getByTestId('bldc-velocity-wheel')).toHaveTextContent('—');
    expect(card.getByText('/bldc_motors/wheel/command')).toBeInTheDocument();
    expect(card.getByText('/bldc_motors/wheel/joint_states')).toBeInTheDocument();

    fireEvent.change(card.getByRole('slider', { name: 'BLDC モーター wheel の指令' }), { target: { value: '40' } });
    expect(client.published.at(-1)).toEqual({
      topic: '/bldc_motors/wheel/command',
      messageType: 'std_msgs/msg/Float64',
      message: { data: 40 },
    });

    fireEvent.change(card.getByRole('slider', { name: 'BLDC モーター wheel の加速の上限' }), { target: { value: '100' } });
    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith('/bldc_motors/wheel', 'max_acceleration', 100));

    // The command arrives at once; the motor is still on its way.
    act(() => client.emit('/bldc_motors/wheel/command', { data: 40 }));
    act(() =>
      client.emit('/bldc_motors/wheel/joint_states', {
        header: { stamp: { sec: 1, nanosec: 0 }, frame_id: '' },
        name: ['wheel_joint'],
        position: [4 * Math.PI],
        velocity: [10],
        effort: [],
      }),
    );
    expect(card.getByTestId('bldc-command-wheel')).toHaveTextContent('40.00 rad/s（382 rpm）');
    expect(card.getByTestId('bldc-velocity-wheel')).toHaveTextContent('10.00 rad/s（95 rpm）');
    expect(card.getByTestId('bldc-gap-wheel')).toHaveTextContent('指令まであと 30.00 rad/s');
    expect(card.getByTestId('bldc-position-wheel')).toHaveTextContent('12.57 rad（2.00 回転）・関節 wheel_joint');
    expect(card.getByRole('img', { name: 'BLDC モーター wheel の指令と実際の速さ' })).toBeInTheDocument();

    act(() =>
      client.emit('/bldc_motors/wheel/joint_states', {
        header: { stamp: { sec: 2, nanosec: 0 }, frame_id: '' },
        name: ['wheel_joint'],
        position: [30],
        velocity: [40],
        effort: [],
      }),
    );
    expect(card.getByTestId('bldc-gap-wheel')).toHaveTextContent('指令どおり');

    fireEvent.click(card.getByRole('button', { name: 'BLDC モーター wheel を止める' }));
    expect(client.published.at(-1)).toMatchObject({ message: { data: 0 } });
    expect(card.getByRole('slider', { name: 'BLDC モーター wheel の指令' })).toHaveValue('0');
  });

  it('sends BLDC motor commands on the topic it was rewired to', async () => {
    const client = new FakeRosClient();
    client.params.set('/bldc_motors/wheel:topic', '/my_command');
    client.params.set('/bldc_motors/wheel:max_acceleration', 250);
    setup({ client, devices: { sensors: [], motors: [], bldcMotors: ['wheel'] } });
    const card = within(bldcCard('wheel'));
    await waitFor(() => expect(card.getByText('/my_command')).toBeInTheDocument());
    // The card shows the new topic a moment before it sends there.
    await waitFor(() => expect(client.openPublishers).toContain('/my_command'));
    await waitFor(() => expect(card.getByRole('slider', { name: 'BLDC モーター wheel の加速の上限' })).toHaveValue('250'));

    fireEvent.change(card.getByRole('slider', { name: 'BLDC モーター wheel の指令' }), { target: { value: '-20' } });
    expect(client.published.at(-1)).toEqual({ topic: '/my_command', messageType: 'std_msgs/msg/Float64', message: { data: -20 } });
  });

  it('sends steps to a stepper motor and shows the angle it has counted to', async () => {
    const { client } = setup({ devices: { sensors: [], motors: [], steppers: ['table'] } });
    const card = within(stepperCard('table'));
    expect(card.getByTestId('stepper-position-table')).toHaveTextContent('—');
    expect(card.getByText('/steppers/table/steps')).toBeInTheDocument();
    expect(card.getByText('/steppers/table/joint_states')).toBeInTheDocument();

    fireEvent.click(card.getByRole('button', { name: 'ステッピングモーター table に +50 ステップ送る' }));
    fireEvent.click(card.getByRole('button', { name: 'ステッピングモーター table に -1 ステップ送る' }));
    expect(client.published).toEqual([
      { topic: '/steppers/table/steps', messageType: 'std_msgs/msg/Int32', message: { data: 50 } },
      { topic: '/steppers/table/steps', messageType: 'std_msgs/msg/Int32', message: { data: -1 } },
    ]);

    fireEvent.change(card.getByRole('slider', { name: 'ステッピングモーター table の速さ' }), { target: { value: '400' } });
    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith('/steppers/table', 'step_rate', 400));
    expect(card.getByText('速さ（ステップ/秒）').parentElement).toHaveTextContent('400');

    // Halfway through a quarter turn: 25 steps of 1.8° counted, stepping at 100 steps/s.
    act(() =>
      client.emit('/steppers/table/joint_states', {
        header: { stamp: { sec: 1, nanosec: 0 }, frame_id: '' },
        name: ['table_joint'],
        position: [Math.PI / 4],
        velocity: [Math.PI],
        effort: [],
      }),
    );
    expect(card.getByTestId('stepper-position-table')).toHaveTextContent('45.0°（0.7854 rad）＝ 25 ステップ');
    expect(card.getByTestId('stepper-velocity-table')).toHaveTextContent('3.14 rad/s（180.0°/s）');
    expect(card.getByTestId('stepper-velocity-table')).toHaveTextContent('table_joint');
    expect(card.getByRole('img', { name: 'ステッピングモーター table の角度' })).toBeInTheDocument();
  });

  it('sends steps on the topic a stepper motor was rewired to', async () => {
    const client = new FakeRosClient();
    client.params.set('/steppers/table:topic', '/my_steps');
    setup({ client, devices: { sensors: [], motors: [], steppers: ['table'] } });
    const card = within(stepperCard('table'));
    await waitFor(() => expect(card.getByText('/my_steps')).toBeInTheDocument());
    // The card shows the new topic a moment before it sends there.
    await waitFor(() => expect(client.openPublishers).toContain('/my_steps'));

    fireEvent.click(card.getByRole('button', { name: 'ステッピングモーター table に +200 ステップ送る' }));
    expect(client.published.at(-1)).toEqual({ topic: '/my_steps', messageType: 'std_msgs/msg/Int32', message: { data: 200 } });
  });

  it('starts a stepper motor speed slider from the rate the node already has', async () => {
    const client = new FakeRosClient();
    client.params.set('/steppers/table:step_rate', 250);
    setup({ client, devices: { sensors: [], motors: [], steppers: ['table'] } });

    await waitFor(() => expect(screen.getByRole('slider', { name: 'ステッピングモーター table の速さ' })).toHaveValue('250'));
  });

  it('starts the GPS fields from what the node already has', async () => {
    const client = new FakeRosClient();
    client.params.set('/gps/roof:latitude', 43.068661);
    client.params.set('/gps/roof:longitude', 141.350755);
    client.params.set('/gps/roof:altitude', 20);
    client.params.set('/gps/roof:fix', 'sbas');
    setup({ client, devices: { sensors: [], motors: [], gps: ['roof'] } });

    await waitFor(() => expect(screen.getByRole('spinbutton', { name: 'GPS roof の緯度' })).toHaveValue(43.068661));
    expect(screen.getByRole('spinbutton', { name: 'GPS roof の経度' })).toHaveValue(141.350755);
    expect(screen.getByRole('spinbutton', { name: 'GPS roof の高度' })).toHaveValue(20);
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'GPS roof の測位の状態' })).toHaveValue('sbas'));
  });

  it('starts the LiDAR sliders from where the node has the obstacle', async () => {
    const client = new FakeRosClient();
    client.params.set('/lidars/top:obstacle_angle', -45);
    client.params.set('/lidars/top:obstacle_distance', 0.5);
    setup({ client, devices: { sensors: [], motors: [], lidars: ['top'] } });

    await waitFor(() => expect(screen.getByRole('slider', { name: 'LiDAR top の障害物の向き' })).toHaveValue('-45'));
    expect(screen.getByRole('slider', { name: 'LiDAR top の障害物までの距離' })).toHaveValue('0.5');
  });

  it('starts the IMU sliders from the attitude the node already has', async () => {
    const client = new FakeRosClient();
    client.params.set('/imus/body:roll', 15);
    client.params.set('/imus/body:pitch', -45);
    client.params.set('/imus/body:yaw', 170);
    setup({ client, devices: { sensors: [], motors: [], imus: ['body'] } });

    await waitFor(() => expect(screen.getByRole('slider', { name: 'IMU body のロール' })).toHaveValue('15'));
    expect(screen.getByRole('slider', { name: 'IMU body のピッチ' })).toHaveValue('-45');
    expect(screen.getByRole('slider', { name: 'IMU body のヨー' })).toHaveValue('170');
  });

  it('starts an ultrasonic slider from the distance the node already has', async () => {
    const client = new FakeRosClient();
    client.params.set('/ultrasonics/front:distance', 2.5);
    setup({ client, devices: { sensors: [], motors: [], ultrasonics: ['front'] } });

    await waitFor(() => expect(screen.getByRole('slider', { name: '超音波距離センサー front の距離' })).toHaveValue('250'));
  });

  it('shows the input and output of a converter and its rule', async () => {
    const client = new FakeRosClient();
    client.params.set('/converters/hot:threshold', 30);
    setup({ client, devices: { sensors: [], motors: [], converters: ['hot'] } });
    const card = within(converterCard('hot'));
    await waitFor(() => expect(card.getByTestId('converter-rule')).toHaveTextContent('入力 >= 30 → true'));
    expect(card.getByTestId('converter-input')).toHaveTextContent('入力: —');
    expect(card.getByTestId('converter-output')).toHaveTextContent('出力: —');

    act(() => client.emit('/converters/hot/input', { data: 31.5 }));
    act(() => client.emit('/converters/hot/output', { data: true }));

    expect(card.getByTestId('converter-input')).toHaveTextContent('入力: 31.5');
    expect(card.getByTestId('converter-output')).toHaveTextContent('出力: true');
  });

  it('changes the threshold of a converter', async () => {
    const { client } = setup({ devices: { sensors: [], motors: [], converters: ['hot'] } });
    const card = within(converterCard('hot'));

    fireEvent.change(card.getByRole('spinbutton', { name: '変換ノード hot のしきい値' }), { target: { value: '40.5' } });
    fireEvent.click(card.getByRole('button', { name: 'しきい値を設定' }));

    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith('/converters/hot', 'threshold', 40.5));
    await waitFor(() => expect(card.getByTestId('converter-rule')).toHaveTextContent('入力 >= 40.5 → true'));
  });

  it('keeps a threshold and a condition set before the first read of the converter\'s parameters came back', async () => {
    const client = new FakeRosClient();
    let finishRead = (_value: number) => {};
    client.getParameter.mockImplementation((_node: string, name: string) =>
      name === 'threshold'
        ? new Promise<number>((resolve) => (finishRead = resolve))
        : Promise.resolve('above'),
    );
    setup({ client, devices: { sensors: [], motors: [], converters: ['near'] } });
    const card = within(converterCard('near'));

    fireEvent.change(card.getByLabelText('変換ノード near の条件'), { target: { value: 'below' } });
    fireEvent.change(card.getByLabelText('変換ノード near のしきい値'), { target: { value: '20' } });
    fireEvent.click(card.getByRole('button', { name: 'しきい値を設定' }));
    await waitFor(() => expect(card.getByTestId('converter-rule')).toHaveTextContent('入力 <= 20 → true'));

    // The slow first read answers with what the node had when it was asked.
    await act(async () => finishRead(30));

    expect(card.getByTestId('converter-rule')).toHaveTextContent('入力 <= 20 → true');
    expect(card.getByLabelText('変換ノード near のしきい値')).toHaveValue(20);
  });

  it('switches a converter between "at or above" and "at or below"', async () => {
    const { client } = setup({ devices: { sensors: [], motors: [], converters: ['hot'] } });
    const card = within(converterCard('hot'));
    const mode = card.getByRole('combobox', { name: '変換ノード hot の条件' });
    expect(mode).toHaveValue('above');

    fireEvent.change(mode, { target: { value: 'below' } });

    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith('/converters/hot', 'mode', 'below'));
    await waitFor(() => expect(card.getByTestId('converter-rule')).toHaveTextContent('入力 <= 30 → true'));
    expect(mode).toHaveValue('below');
  });

  it('starts from the mode the converter already has', async () => {
    const client = new FakeRosClient();
    client.params.set('/converters/hot:mode', 'below');
    client.params.set('/converters/hot:threshold', 20);
    setup({ client, devices: { sensors: [], motors: [], converters: ['hot'] } });
    const card = within(converterCard('hot'));

    await waitFor(() => expect(card.getByTestId('converter-rule')).toHaveTextContent('入力 <= 20 → true'));
    expect(card.getByRole('combobox', { name: '変換ノード hot の条件' })).toHaveValue('below');
  });

  it('keeps the mode when the converter rejects it', async () => {
    const client = new FakeRosClient();
    client.failSetParameterWith = 'mode must be one of: above, below';
    setup({ client, devices: { sensors: [], motors: [], converters: ['hot'] } });
    const card = within(converterCard('hot'));

    fireEvent.change(card.getByRole('combobox', { name: '変換ノード hot の条件' }), { target: { value: 'below' } });

    expect(await screen.findByRole('alert')).toHaveTextContent('mode must be one of');
    expect(card.getByTestId('converter-rule')).toHaveTextContent('入力 >= 30 → true');
  });

  it('remaps the input and the output of a converter separately', async () => {
    const { client } = setup({ devices: { sensors: [], motors: [], converters: ['hot'] } });
    const card = within(converterCard('hot'));

    fireEvent.click(card.getByRole('button', { name: '変換ノード hot の入力トピックを変更' }));
    fireEvent.change(card.getByRole('textbox', { name: '変換ノード hot の入力トピック' }), {
      target: { value: '/thermometers/room/temperature' },
    });
    fireEvent.click(card.getByRole('button', { name: '適用' }));
    await waitFor(() => expect(client.subscriberCount('/thermometers/room/temperature')).toBe(1));
    expect(client.setParameter).toHaveBeenCalledWith('/converters/hot', 'topic', '/thermometers/room/temperature');

    fireEvent.click(card.getByRole('button', { name: '変換ノード hot の出力トピックを変更' }));
    fireEvent.change(card.getByRole('textbox', { name: '変換ノード hot の出力トピック' }), {
      target: { value: '/leds/desk/on' },
    });
    fireEvent.click(card.getByRole('button', { name: '適用' }));
    await waitFor(() => expect(client.subscriberCount('/leds/desk/on')).toBe(1));
    expect(client.setParameter).toHaveBeenCalledWith('/converters/hot', 'output_topic', '/leds/desk/on');
    expect(client.subscriberCount('/converters/hot/output')).toBe(0);
  });

  it('turns a servo arm to the angle the servo reports, and shows the command next to it', () => {
    const { client } = setup({ devices: { sensors: [], motors: [], servos: ['arm'] } });
    const card = within(servoCard('arm'));
    expect(card.getByTestId('servo-command')).toHaveTextContent('指令: —');
    expect(card.getByTestId('servo-angle')).toHaveTextContent('実際の角度: —');
    expect(card.getByTestId('servo-arm')).toHaveAttribute('transform', 'rotate(-90 60 60)');

    act(() => client.emit('/servos/arm/angle', { data: 30 }));
    expect(card.getByTestId('servo-command')).toHaveTextContent('指令: 30.0°');
    // The arm follows what the servo reports, not the command.
    expect(card.getByTestId('servo-arm')).toHaveAttribute('transform', 'rotate(-90 60 60)');

    act(() => client.emit('/servos/arm/position', { data: 30 }));
    expect(card.getByTestId('servo-angle')).toHaveTextContent('実際の角度: 30°');
    expect(card.getByTestId('servo-arm')).toHaveAttribute('transform', 'rotate(-30 60 60)');
  });

  it('shows that a servo command past the end stop is out of range', () => {
    const { client } = setup({ devices: { sensors: [], motors: [], servos: ['arm'] } });
    const card = within(servoCard('arm'));

    act(() => client.emit('/servos/arm/angle', { data: 250 }));
    act(() => client.emit('/servos/arm/position', { data: 180 }));

    expect(card.getByTestId('servo-command')).toHaveTextContent('指令: 250.0°（範囲外）');
    expect(card.getByTestId('servo-angle')).toHaveTextContent('実際の角度: 180°');
  });

  it('keeps showing the reported angle of a servo whose input was remapped', async () => {
    const { client } = setup({ devices: { sensors: [], motors: [], servos: ['arm'] } });
    const card = within(servoCard('arm'));
    act(() => client.emit('/servos/arm/angle', { data: 30 }));
    fireEvent.click(card.getByRole('button', { name: 'サーボ arm の結線を変更' }));
    fireEvent.change(card.getByRole('textbox', { name: 'サーボ arm の入力トピック' }), {
      target: { value: '/sensors/front/distance' },
    });
    fireEvent.click(card.getByRole('button', { name: '適用' }));
    await waitFor(() => expect(client.subscriberCount('/sensors/front/distance')).toBe(1));

    // The command belongs to the old topic, so it is unknown until the new topic speaks.
    expect(card.getByTestId('servo-command')).toHaveTextContent('指令: —');
    act(() => client.emit('/servos/arm/position', { data: 50 }));
    expect(card.getByTestId('servo-angle')).toHaveTextContent('実際の角度: 50°');
  });

  it('remaps a servo onto a sensor output', async () => {
    const { client } = setup({ devices: { sensors: [], motors: [], servos: ['arm'] } });
    const card = within(servoCard('arm'));
    fireEvent.click(card.getByRole('button', { name: 'サーボ arm の結線を変更' }));
    fireEvent.change(card.getByRole('textbox', { name: 'サーボ arm の入力トピック' }), {
      target: { value: '/sensors/front/distance' },
    });
    fireEvent.click(card.getByRole('button', { name: '適用' }));

    await waitFor(() => expect(client.subscriberCount('/sensors/front/distance')).toBe(1));
    expect(client.setParameter).toHaveBeenCalledWith('/servos/arm', 'topic', '/sensors/front/distance');
  });

  it('sounds a buzzer while its input topic says true', () => {
    const { client } = setup({ devices: { sensors: [], motors: [], buzzers: ['alarm'] } });
    const state = within(buzzerCard('alarm')).getByTestId('buzzer-state');
    expect(state).toHaveTextContent('静か');

    act(() => client.emit('/buzzers/alarm/on', { data: true }));
    expect(state).toHaveTextContent('鳴っている');

    act(() => client.emit('/buzzers/alarm/on', { data: false }));
    expect(state).toHaveTextContent('静か');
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

  it('changes the stop threshold of the safety controller', async () => {
    const { client } = setup();
    client.params.set('safety_controller:threshold', 20);
    const threshold = await screen.findByRole('slider', { name: 'しきい値' });

    fireEvent.change(threshold, { target: { value: '35' } });

    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith('safety_controller', 'threshold', 35));
    expect(screen.getByText(/35 cm 以下で全モーター停止/)).toBeInTheDocument();
  });

  it('wires extra topics into the safety controller', async () => {
    const { client } = setup();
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

  it('remaps the output topic of a sensor and follows it', async () => {
    const { client } = setup();
    fireEvent.click(screen.getByRole('button', { name: '距離センサー front の結線を変更' }));

    fireEvent.change(screen.getByRole('textbox', { name: '距離センサー front の出力トピック' }), {
      target: { value: '/my_custom_distance' },
    });
    fireEvent.click(screen.getByRole('button', { name: '適用' }));

    await waitFor(() =>
      expect(client.setParameter).toHaveBeenCalledWith('/sensors/front', 'topic', '/my_custom_distance'),
    );
    await waitFor(() => expect(client.subscriberCount('/my_custom_distance')).toBe(1));
    expect(client.subscriberCount('/sensors/front/distance')).toBe(0);
    act(() => client.emit('/my_custom_distance', { data: 12 }));
    expect(screen.getByTestId('measured-distance-front')).toHaveTextContent('12.0 cm');
  });

  it('shows the remapped topic a device already uses', async () => {
    const client = new FakeRosClient();
    client.params.set('/sensors/front:topic', '/custom/distance');
    client.params.set('/motors/main:topic', '~/cmd_vel');

    setup({ client });

    await waitFor(() => expect(client.subscriberCount('/custom/distance')).toBe(1));
    expect(client.subscriberCount('/motors/main/cmd_vel')).toBe(1);
  });

  it('remaps the input topic of a motor', async () => {
    const { client } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'DC モーター main の結線を変更' }));

    fireEvent.change(screen.getByRole('textbox', { name: 'DC モーター main の入力トピック' }), {
      target: { value: '/custom/cmd' },
    });
    fireEvent.click(screen.getByRole('button', { name: '適用' }));

    await waitFor(() => expect(client.subscriberCount('/custom/cmd')).toBe(1));
    expect(client.setParameter).toHaveBeenCalledWith('/motors/main', 'topic', '/custom/cmd');
  });

  it('shows "no signal" when a motor stops receiving commands', () => {
    vi.useFakeTimers();
    try {
      const { client } = setup();
      act(() => client.emit('/motors/main/cmd_vel', TWIST(0.5)));
      expect(within(motorCard('main')).getByTestId('motor-motion')).toHaveTextContent('前進');

      act(() => vi.advanceTimersByTime(600));

      expect(within(motorCard('main')).getByTestId('motor-motion')).toHaveTextContent('信号なし');
      expect(within(motorCard('main')).getByTestId('motor-speed')).toHaveTextContent('linear.x = 0.00');
    } finally {
      vi.useRealTimers();
    }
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
