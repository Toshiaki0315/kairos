// @vitest-environment jsdom
import { act, screen, within } from '@testing-library/react';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { FakeRosClient } from '../ros/testing/FakeRosClient';
import { BldcMotorCard } from './BldcMotorCard';
import { ColorSensorCard } from './ColorSensorCard';
import { ConverterCard } from './ConverterCard';
import { DiffDriveCard } from './DiffDriveCard';
import { GpsCard } from './GpsCard';
import { ImuCard } from './ImuCard';
import { LidarCard } from './LidarCard';
import { LinearActuatorCard } from './LinearActuatorCard';
import { MotorCard } from './MotorCard';
import { SafetyControllerCard } from './SafetyControllerCard';
import { SensorCard } from './SensorCard';
import { ServoCard } from './ServoCard';
import { StepperCard } from './StepperCard';
import { UltrasonicCard } from './UltrasonicCard';
import { renderCard, type DeviceCardProps } from './testing/renderCard';

const header = { stamp: { sec: 1, nanosec: 0 }, frame_id: 'x' };
const xyz = (value: number | null) => ({ x: value, y: value, z: value });
const list = (value: number | null, length: number) => Array.from({ length }, () => value);
const joint = (value: number | null) => ({ header, name: ['j'], position: [value], velocity: [value], effort: [] });
const odometry = (value: number | null) => ({
  header,
  child_frame_id: 'c',
  pose: { pose: { position: xyz(value), orientation: { ...xyz(value), w: value } }, covariance: list(value, 36) },
  twist: { twist: { linear: xyz(value), angular: xyz(value) }, covariance: list(value, 36) },
});

const Rover = (props: DeviceCardProps) => <DiffDriveCard senders={{}} {...props} />;
const Controller = ({ client, connected, onError }: DeviceCardProps) => (
  <SafetyControllerCard
    client={client}
    connected={connected}
    running
    inputs={[
      { name: '/a', type: 'std_msgs/msg/Float32' },
      { name: '/b', type: 'std_msgs/msg/Float32' },
    ]}
    onKill={() => {}}
    onStart={() => {}}
    onError={onError}
  />
);

/** Each card with what it listens to, as sent with the number `value` in every float. */
const CARDS: [string, ComponentType<DeviceCardProps>, Record<string, (value: number | null) => unknown>, string[]][] = [
  ['a DC motor', MotorCard, {
    '/motors/x/cmd_vel': (v) => ({ linear: xyz(v), angular: xyz(v) }),
    '/motors/x/speed': (v) => ({ data: v }),
  }, ['motor-motion', 'motor-speed', 'motor-actual-speed']],
  ['a distance sensor', SensorCard, { '/sensors/x/distance': (v) => ({ data: v }) }, ['measured-distance-x']],
  ['the safety controller', Controller, { '/a': (v) => ({ data: v }) }, []],
  ['a servo', ServoCard, {
    '/servos/x/angle': (v) => ({ data: v }),
    '/servos/x/position': (v) => ({ data: v }),
  }, ['servo-command', 'servo-angle']],
  ['a converter', ConverterCard, { '/converters/x/input': (v) => ({ data: v }) }, []],
  ['a color sensor', ColorSensorCard, {
    '/color_sensors/x/color': (v) => ({ r: v, g: v, b: v, a: v }),
  }, ['measured-rgb-x']],
  ['an IMU', ImuCard, {
    '/imus/x/data': (v) => ({
      header,
      orientation: { ...xyz(v), w: v },
      orientation_covariance: list(v, 9),
      angular_velocity: xyz(v),
      angular_velocity_covariance: list(v, 9),
      linear_acceleration: xyz(v),
      linear_acceleration_covariance: list(v, 9),
    }),
  }, ['imu-attitude-x', 'imu-orientation-x', 'imu-angular-x', 'imu-acceleration-x', 'imu-covariance-x']],
  ['an ultrasonic sensor', UltrasonicCard, {
    '/ultrasonics/x/range': (v) => ({ header, radiation_type: 0, field_of_view: v, min_range: v, max_range: v, range: v }),
  }, ['ultrasonic-how-x']],
  ['a LiDAR', LidarCard, {
    '/lidars/x/scan': (v) => ({
      header, angle_min: v, angle_max: v, angle_increment: v, time_increment: v, scan_time: v,
      range_min: v, range_max: v, ranges: [1, v], intensities: [],
    }),
  }, ['lidar-summary-x']],
  ['a GPS receiver', GpsCard, {
    '/gps/x/fix': (v) => ({
      header, status: { status: 0, service: 1 }, latitude: 35, longitude: 139, altitude: v,
      position_covariance: list(v, 9), position_covariance_type: 2,
    }),
  }, ['gps-position-x', 'gps-certainty-x']],
  ['a stepper motor', StepperCard, {
    '/steppers/x/joint_states': joint,
  }, ['stepper-position-x', 'stepper-velocity-x']],
  ['a BLDC motor', BldcMotorCard, {
    '/bldc_motors/x/command': (v) => ({ data: v }),
    '/bldc_motors/x/joint_states': joint,
  }, ['bldc-command-x', 'bldc-velocity-x', 'bldc-position-x']],
  ['a linear actuator', LinearActuatorCard, {
    '/linear_actuators/x/command': (v) => ({ data: v }),
    '/linear_actuators/x/joint_states': joint,
  }, ['linear-command-x', 'linear-position-x', 'linear-velocity-x', 'linear-frames-x']],
  ['a diff drive', Rover, {
    '/diff_drives/x/odom': odometry,
    '/diff_drives/x/ground_truth': odometry,
    '/diff_drives/x/joint_states': (v) => ({ header, name: ['l', 'r'], position: [v, v], velocity: [v, v], effort: [] }),
  }, ['diff-odom-x', 'diff-truth-x', 'diff-twist-x', 'diff-wheels-x']],
];

// rosbridge sends NaN and ±inf as null. One node of a learner's own that calculated wrong made
// the card throw, and with it went the whole window.
describe('A card that receives a float that is no number', () => {
  let consoleError: MockInstance;
  beforeEach(() => {
    consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => consoleError.mockRestore());

  it.each(CARDS)('says so on %s, and shows the next number', async (_name, Card, topics, testIds) => {
    const client = new FakeRosClient();
    const { container } = renderCard(Card, 'x', { client });
    await act(async () => {});
    for (const topic of Object.keys(topics)) expect([...client.subscriptions.keys()]).toContain(topic);

    act(() => Object.entries(topics).forEach(([topic, message]) => client.emit(topic, message(null))));

    expect(container).toHaveTextContent('値なし');
    for (const id of testIds) expect(screen.getByTestId(id), id).toHaveTextContent('値なし');
    // What cannot be drawn is left out rather than drawn at NaN.
    const attributes = [...container.querySelectorAll('*')].flatMap((element) => [...element.attributes].map((a) => a.value));
    expect(attributes.filter((value) => /NaN|Infinity/.test(value))).toEqual([]);

    act(() => Object.entries(topics).forEach(([topic, message]) => client.emit(topic, message(1))));

    expect(container).not.toHaveTextContent('値なし');
    // React complains of an attribute or a style that is NaN.
    expect(consoleError).not.toHaveBeenCalled();
  });

  it('does not take it for the nearest reading of the safety controller', () => {
    const { client } = renderCard(Controller, 'x');

    act(() => client.emit('/a', { data: null }));
    act(() => client.emit('/b', { data: 50 }));

    const a = within(screen.getByRole('listitem', { name: '/a' }));
    const b = within(screen.getByRole('listitem', { name: '/b' }));
    expect(a.getByText('値なし')).toBeInTheDocument();
    expect(a.queryByText('最も近い')).toBeNull();
    expect(b.getByText('最も近い')).toBeInTheDocument();
  });
});
