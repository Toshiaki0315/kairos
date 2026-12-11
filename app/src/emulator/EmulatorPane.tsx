import { Fragment, useCallback, useState } from 'react';
import { SAFETY_CONTROLLER_DEVICE, addDevice, removeDevice, type DeviceKind, type DeviceNames } from '../ros/devices';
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
import { SafetyControllerCard } from './SafetyControllerCard';
import { SensorCard } from './SensorCard';
import { ServoCard } from './ServoCard';
import { SetupBar } from './SetupBar';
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
  /** Called after a device was added or removed, so the graph can be re-read right away. */
  onDevicesChanged: () => void;
  /** Saves and opens setup files; defaults to the one the KaiRos app provides, and is missing outside it. */
  setupFiles?: SetupFileApi;
}

export function EmulatorPane({
  client,
  connectionState,
  devices,
  controllerRunning,
  onDevicesChanged,
  setupFiles = window.kairos?.setup,
}: EmulatorPaneProps) {
  const connected = connectionState === 'connected';
  const [error, setError] = useState<string | null>(null);
  const [loads, setLoads] = useState(0);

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
          connected={connected}
          onError={setError}
          onLoaded={() => {
            setLoads((n) => n + 1);
            onDevicesChanged();
          }}
        />
      )}

      {devices === null && <p className="placeholder">デバイスを読み込んでいます…（ROS 2 への接続を待っています）</p>}

      {/* Remounted after a setup is loaded, so every card reads the parameters it set. */}
      <Fragment key={loads}>
        {/* In the order the data flows: who sends it, who works on it, who receives it. */}
        {devices && (
          <DeviceGroup title="送る側" kinds="距離センサー・超音波距離センサー・IMU・LiDAR・GPS・温度センサー・照度センサー・カラーセンサー・スイッチ">
            {devices.sensors.map((name) => (
              <SensorCard
                key={name}
                client={client}
                name={name}
                connected={connected}
                onError={onDeviceError}
                onRemove={() => onRemove('sensor', name)}
              />
            ))}
            {devices.ultrasonics.map((name) => (
              <UltrasonicCard
                key={name}
                client={client}
                name={name}
                connected={connected}
                onError={onDeviceError}
                onRemove={() => onRemove('ultrasonic', name)}
              />
            ))}
            {devices.imus.map((name) => (
              <ImuCard
                key={name}
                client={client}
                name={name}
                connected={connected}
                onError={onDeviceError}
                onRemove={() => onRemove('imu', name)}
              />
            ))}
            {devices.lidars.map((name) => (
              <LidarCard
                key={name}
                client={client}
                name={name}
                connected={connected}
                onError={onDeviceError}
                onRemove={() => onRemove('lidar', name)}
              />
            ))}
            {devices.gps.map((name) => (
              <GpsCard
                key={name}
                client={client}
                name={name}
                connected={connected}
                onError={onDeviceError}
                onRemove={() => onRemove('gps', name)}
              />
            ))}
            {devices.thermometers.map((name) => (
              <ThermometerCard
                key={name}
                client={client}
                name={name}
                connected={connected}
                onError={onDeviceError}
                onRemove={() => onRemove('thermometer', name)}
              />
            ))}
            {devices.lightSensors.map((name) => (
              <LightSensorCard
                key={name}
                client={client}
                name={name}
                connected={connected}
                onError={onDeviceError}
                onRemove={() => onRemove('light_sensor', name)}
              />
            ))}
            {devices.colorSensors.map((name) => (
              <ColorSensorCard
                key={name}
                client={client}
                name={name}
                connected={connected}
                onError={onDeviceError}
                onRemove={() => onRemove('color_sensor', name)}
              />
            ))}
            {devices.switches.map((name) => (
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

        {devices && (
          <DeviceGroup title="加工する" kinds="安全制御・変換ノード">
            <SafetyControllerCard
              client={client}
              connected={connected}
              running={controllerRunning}
              onKill={() => onRemove('controller', SAFETY_CONTROLLER_DEVICE)}
              onStart={() => void onAdd('controller', SAFETY_CONTROLLER_DEVICE)}
              onError={onDeviceError}
            />
            {devices.converters.map((name) => (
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

        {devices && (
          <DeviceGroup title="受ける側" kinds="DC モーター・サーボ・ステッピングモーター・BLDC モーター・リニアアクチュエーター・差動二輪・LED・ブザー">
            {devices.motors.map((name) => (
              <MotorCard
                key={name}
                client={client}
                name={name}
                connected={connected}
                onError={onDeviceError}
                onRemove={() => onRemove('motor', name)}
              />
            ))}
            {devices.servos.map((name) => (
              <ServoCard
                key={name}
                client={client}
                name={name}
                connected={connected}
                onError={onDeviceError}
                onRemove={() => onRemove('servo', name)}
              />
            ))}
            {devices.steppers.map((name) => (
              <StepperCard
                key={name}
                client={client}
                name={name}
                connected={connected}
                onError={onDeviceError}
                onRemove={() => onRemove('stepper', name)}
              />
            ))}
            {devices.bldcMotors.map((name) => (
              <BldcMotorCard
                key={name}
                client={client}
                name={name}
                connected={connected}
                onError={onDeviceError}
                onRemove={() => onRemove('bldc_motor', name)}
              />
            ))}
            {devices.linearActuators.map((name) => (
              <LinearActuatorCard
                key={name}
                client={client}
                name={name}
                connected={connected}
                onError={onDeviceError}
                onRemove={() => onRemove('linear_actuator', name)}
              />
            ))}
            {devices.diffDrives.map((name) => (
              <DiffDriveCard
                key={name}
                client={client}
                name={name}
                connected={connected}
                onError={onDeviceError}
                onRemove={() => onRemove('diff_drive', name)}
              />
            ))}
            {devices.leds.map((name) => (
              <LedCard
                key={name}
                client={client}
                name={name}
                connected={connected}
                onError={onDeviceError}
                onRemove={() => onRemove('led', name)}
              />
            ))}
            {devices.buzzers.map((name) => (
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
