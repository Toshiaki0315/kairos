import { useCallback, useEffect, useState } from 'react';
import { addDevice, removeDevice, type DeviceKind, type DeviceNames } from '../ros/devices';
import { SAFETY_CONTROLLER_NODE } from '../ros/graph';
import type { RosClient, RosConnectionState } from '../ros/types';
import { AddDeviceForm } from './AddDeviceForm';
import { errorMessage } from './errors';
import { MotorCard } from './MotorCard';
import { SensorCard } from './SensorCard';

export interface EmulatorPaneProps {
  client: RosClient;
  connectionState: RosConnectionState;
  /** Sensors and motors currently in the ROS graph, or null until it has been read. */
  devices: DeviceNames | null;
  /** Called after a device was added or removed, so the graph can be re-read right away. */
  onDevicesChanged: () => void;
}

export function EmulatorPane({ client, connectionState, devices, onDevicesChanged }: EmulatorPaneProps) {
  const connected = connectionState === 'connected';
  const [safetyEnabled, setSafetyEnabled] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Reflect the controller's current parameter, which may differ from the default.
  useEffect(() => {
    if (!connected) return;
    let cancelled = false;
    client
      .getParameter(SAFETY_CONTROLLER_NODE, 'enabled')
      .then((enabled) => {
        if (!cancelled && typeof enabled === 'boolean') setSafetyEnabled(enabled);
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(errorMessage(e));
      });
    return () => {
      cancelled = true;
    };
  }, [client, connected]);

  const onSafetyChange = (enabled: boolean) => {
    setError(null);
    setSafetyEnabled(enabled);
    client.setParameter(SAFETY_CONTROLLER_NODE, 'enabled', enabled).catch((e: unknown) => {
      setSafetyEnabled(!enabled);
      setError(errorMessage(e));
    });
  };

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

      <section className="device">
        <h3>
          安全制御 <code>/{SAFETY_CONTROLLER_NODE}</code>
        </h3>
        <label className="toggle-row">
          <input
            type="checkbox"
            checked={safetyEnabled}
            disabled={!connected}
            aria-label="安全制御"
            onChange={(e) => onSafetyChange(e.target.checked)}
          />
          {safetyEnabled ? '有効（最も近いセンサーが 20 cm 以下で全モーター停止）' : '無効（障害物を無視）'}
        </label>
      </section>

      {devices?.motors.map((name) => (
        <MotorCard key={name} client={client} name={name} connected={connected} onRemove={() => onRemove('motor', name)} />
      ))}

      {error && (
        <p role="alert" className="error-message">
          {error}
        </p>
      )}
    </div>
  );
}
