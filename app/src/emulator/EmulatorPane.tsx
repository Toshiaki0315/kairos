import { Fragment, useCallback, useState } from 'react';
import { SAFETY_CONTROLLER_DEVICE, addDevice, removeDevice, type DeviceKind, type DeviceNames } from '../ros/devices';
import type { Senders } from '../ros/rosGraph';
import type { RosClient, RosConnectionState } from '../ros/types';
import type { SetupFileApi } from '../../electron/ipc';
import { AddDeviceForm } from './AddDeviceForm';
import { BldcMotorCard } from './BldcMotorCard';
import { BuzzerCard } from './BuzzerCard';
import { ConverterCard } from './ConverterCard';
import { DeviceGroup } from './DeviceGroup';
import { DiffDriveCard } from './DiffDriveCard';
import { errorMessage } from './errors';
import { LedCard } from './LedCard';
import { GpsCard } from './GpsCard';
import { ImuCard } from './ImuCard';
import { LidarCard } from './LidarCard';
import { LightSensorCard } from './LightSensorCard';
import { LinearActuatorCard } from './LinearActuatorCard';
import { ColorSensorCard } from './ColorSensorCard';
import { MotorCard } from './MotorCard';
import { SafetyControllerCard, type SensorInput } from './SafetyControllerCard';
import { SensorCard } from './SensorCard';
import { ServoCard } from './ServoCard';
import { SetupBar } from './SetupBar';
import { anyListed, devicesInSetup, devicesRemovedBy, withoutDevices, type DeviceRef } from './setupFile';
import { StepperCard } from './StepperCard';
import { SwitchCard } from './SwitchCard';
import { ThermometerCard } from './ThermometerCard';
import { UltrasonicCard } from './UltrasonicCard';

export interface EmulatorPaneProps {
  client: RosClient;
  connectionState: RosConnectionState;
  /** Devices currently in the ROS graph, or null until it has been read. */
  devices: DeviceNames | null;
  /** Whether /safety_controller is in the ROS graph. */
  controllerRunning: boolean;
  /** Whether /world, the room the diff drives run in, is in the ROS graph. */
  worldRunning?: boolean;
  /** The nodes that send on each topic; a diff drive that another one than this window sends to is not driven by hand. */
  senders?: Senders;
  /** The sensor topics /safety_controller reads, with their types. */
  controllerInputs?: SensorInput[];
  /** Called after a device was added or removed, so the graph can be re-read right away. */
  onDevicesChanged: () => void;
  /** Saves and opens setup files; defaults to the one the KaiRos app provides, and is missing outside it. */
  setupFiles?: SetupFileApi;
}

const NOBODY: Senders = {};

export function EmulatorPane({
  client,
  connectionState,
  devices,
  controllerRunning,
  worldRunning = false,
  senders = NOBODY,
  controllerInputs,
  onDevicesChanged,
  setupFiles = window.kairos?.setup,
}: EmulatorPaneProps) {
  const connected = connectionState === 'connected';
  const [error, setError] = useState<string | null>(null);
  const [loads, setLoads] = useState(0);
  // The devices the last load removed. The graph lists them for a while yet, and their cards would
  // read the parameters of nodes that are gone, so they are left out until the graph catches up.
  const [gone, setGone] = useState<DeviceRef[]>([]);
  const listed = devices ? devicesInSetup(devices, controllerRunning, worldRunning) : [];
  if (gone.length > 0 && devices && !anyListed(listed, gone)) setGone([]);
  const shown = devices && withoutDevices(devices, gone);
  const controllerShownRunning = controllerRunning && !gone.some(({ kind }) => kind === 'controller');

  const onAdd = async (kind: DeviceKind, name: string) => {
    setError(null);
    try {
      await addDevice(client, kind, name);
      onDevicesChanged();
      return true;
    } catch (e) {
      setError(errorMessage(e));
      return false;
    }
  };

  const onRemove = (kind: DeviceKind, name: string) => {
    setError(null);
    removeDevice(client, kind, name)
      .then(onDevicesChanged)
      .catch((e: unknown) => setError(errorMessage(e)));
  };

  const onDeviceError = useCallback((message: string) => setError(message), []);

  return (
    <div className="emulator">
      <AddDeviceForm connected={connected} onAdd={onAdd} />
      {setupFiles && (
        <SetupBar
          client={client}
          api={setupFiles}
          devices={devices}
          controllerRunning={controllerRunning}
          worldRunning={worldRunning}
          connected={connected}
          onError={setError}
          onLoaded={(setup, removed) => {
            // Only what was really removed: a device that could not be is still running.
            if (devices) setGone(devicesRemovedBy(removed, setup));
            setLoads((n) => n + 1);
            onDevicesChanged();
          }}
        />
      )}

      {devices === null && <p className="placeholder">デバイスを読み込んでいます…（ROS 2 への接続を待っています）</p>}

      {/* Remounted after a setup is loaded, so every card reads the parameters it set. */}
      <Fragment key={loads}>
        {/* In the order the data flows: who sends it, who works on it, who receives it. */}
        {shown && (
          <DeviceGroup title="送る側" kinds="距離センサー・超音波距離センサー・IMU・LiDAR・GPS・温度センサー・照度センサー・カラーセンサー・スイッチ">
            {shown.sensors.map((name) => (
              <SensorCard
                key={name}
                client={client}
                name={name}
                connected={connected}
                onError={onDeviceError}
                onRemove={() => onRemove('sensor', name)}
              />
            ))}
            {shown.ultrasonics.map((name) => (
              <UltrasonicCard
                key={name}
                client={client}
                name={name}
                connected={connected}
                onError={onDeviceError}
                bases={shown.diffDrives}
                worldRunning={worldRunning}
                onRemove={() => onRemove('ultrasonic', name)}
              />
            ))}
            {shown.imus.map((name) => (
              <ImuCard
                key={name}
                client={client}
                name={name}
                connected={connected}
                onError={onDeviceError}
                onRemove={() => onRemove('imu', name)}
              />
            ))}
            {shown.lidars.map((name) => (
              <LidarCard
                key={name}
                client={client}
                name={name}
                connected={connected}
                onError={onDeviceError}
                bases={shown.diffDrives}
                worldRunning={worldRunning}
                onRemove={() => onRemove('lidar', name)}
              />
            ))}
            {shown.gps.map((name) => (
              <GpsCard
                key={name}
                client={client}
                name={name}
                connected={connected}
                onError={onDeviceError}
                onRemove={() => onRemove('gps', name)}
              />
            ))}
            {shown.thermometers.map((name) => (
              <ThermometerCard
                key={name}
                client={client}
                name={name}
                connected={connected}
                onError={onDeviceError}
                onRemove={() => onRemove('thermometer', name)}
              />
            ))}
            {shown.lightSensors.map((name) => (
              <LightSensorCard
                key={name}
                client={client}
                name={name}
                connected={connected}
                onError={onDeviceError}
                onRemove={() => onRemove('light_sensor', name)}
              />
            ))}
            {shown.colorSensors.map((name) => (
              <ColorSensorCard
                key={name}
                client={client}
                name={name}
                connected={connected}
                onError={onDeviceError}
                onRemove={() => onRemove('color_sensor', name)}
              />
            ))}
            {shown.switches.map((name) => (
              <SwitchCard
                key={name}
                client={client}
                name={name}
                connected={connected}
                onError={onDeviceError}
                onRemove={() => onRemove('switch', name)}
              />
            ))}
          </DeviceGroup>
        )}

        {shown && (
          <DeviceGroup title="加工する" kinds="安全制御・変換ノード">
            <SafetyControllerCard
              client={client}
              connected={connected}
              running={controllerShownRunning}
              inputs={controllerInputs}
              onKill={() => onRemove('controller', SAFETY_CONTROLLER_DEVICE)}
              onStart={() => void onAdd('controller', SAFETY_CONTROLLER_DEVICE)}
              onError={onDeviceError}
            />
            {shown.converters.map((name) => (
              <ConverterCard
                key={name}
                client={client}
                name={name}
                connected={connected}
                onError={onDeviceError}
                onRemove={() => onRemove('converter', name)}
              />
            ))}
          </DeviceGroup>
        )}

        {shown && (
          <DeviceGroup title="受ける側" kinds="DC モーター・サーボ・ステッピングモーター・BLDC モーター・リニアアクチュエーター・差動二輪・LED・ブザー">
            {shown.motors.map((name) => (
              <MotorCard
                key={name}
                client={client}
                name={name}
                connected={connected}
                onError={onDeviceError}
                onRemove={() => onRemove('motor', name)}
              />
            ))}
            {shown.servos.map((name) => (
              <ServoCard
                key={name}
                client={client}
                name={name}
                connected={connected}
                onError={onDeviceError}
                onRemove={() => onRemove('servo', name)}
              />
            ))}
            {shown.steppers.map((name) => (
              <StepperCard
                key={name}
                client={client}
                name={name}
                connected={connected}
                onError={onDeviceError}
                onRemove={() => onRemove('stepper', name)}
              />
            ))}
            {shown.bldcMotors.map((name) => (
              <BldcMotorCard
                key={name}
                client={client}
                name={name}
                connected={connected}
                onError={onDeviceError}
                onRemove={() => onRemove('bldc_motor', name)}
              />
            ))}
            {shown.linearActuators.map((name) => (
              <LinearActuatorCard
                key={name}
                client={client}
                name={name}
                connected={connected}
                onError={onDeviceError}
                onRemove={() => onRemove('linear_actuator', name)}
              />
            ))}
            {shown.diffDrives.map((name) => (
              <DiffDriveCard
                key={name}
                client={client}
                name={name}
                connected={connected}
                senders={senders}
                onError={onDeviceError}
                onRemove={() => onRemove('diff_drive', name)}
              />
            ))}
            {shown.leds.map((name) => (
              <LedCard
                key={name}
                client={client}
                name={name}
                connected={connected}
                onError={onDeviceError}
                onRemove={() => onRemove('led', name)}
              />
            ))}
            {shown.buzzers.map((name) => (
              <BuzzerCard
                key={name}
                client={client}
                name={name}
                connected={connected}
                onError={onDeviceError}
                onRemove={() => onRemove('buzzer', name)}
              />
            ))}
          </DeviceGroup>
        )}
      </Fragment>

      {error && (
        <p role="alert" className="error-message">
          {error}
        </p>
      )}
    </div>
  );
}
