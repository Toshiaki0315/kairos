import { useCallback, useState } from 'react';
import { SAFETY_CONTROLLER_DEVICE, addDevice, removeDevice, type DeviceKind, type DeviceNames } from '../ros/devices';
import type { RosClient, RosConnectionState } from '../ros/types';
import { AddDeviceForm } from './AddDeviceForm';
import { errorMessage } from './errors';
import { MotorCard } from './MotorCard';
import { SafetyControllerCard } from './SafetyControllerCard';
import { SensorCard } from './SensorCard';

export interface EmulatorPaneProps {
  client: RosClient;
  connectionState: RosConnectionState;
  /** Sensors and motors currently in the ROS graph, or null until it has been read. */
  devices: DeviceNames | null;
  /** Whether /safety_controller is in the ROS graph. */
  controllerRunning: boolean;
  /** Called after a device was added or removed, so the graph can be re-read right away. */
  onDevicesChanged: () => void;
}

export function EmulatorPane({
  client,
  connectionState,
  devices,
  controllerRunning,
  onDevicesChanged,
}: EmulatorPaneProps) {
  const connected = connectionState === 'connected';
  const [error, setError] = useState<string | null>(null);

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

      {devices === null && <p className="placeholder">デバイスを読み込んでいます…（ROS 2 への接続を待っています）</p>}

      {devices?.sensors.map((name) => (
        <SensorCard
          key={name}
          client={client}
          name={name}
          connected={connected}
          onError={onDeviceError}
          onRemove={() => onRemove('sensor', name)}
        />
      ))}

      {devices && (
        <SafetyControllerCard
          client={client}
          connected={connected}
          running={controllerRunning}
          onKill={() => onRemove('controller', SAFETY_CONTROLLER_DEVICE)}
          onStart={() => void onAdd('controller', SAFETY_CONTROLLER_DEVICE)}
          onError={onDeviceError}
        />
      )}

      {devices?.motors.map((name) => (
        <MotorCard
          key={name}
          client={client}
          name={name}
          connected={connected}
          onError={onDeviceError}
          onRemove={() => onRemove('motor', name)}
        />
      ))}

      {error && (
        <p role="alert" className="error-message">
          {error}
        </p>
      )}
    </div>
  );
}
