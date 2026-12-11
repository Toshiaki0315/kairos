import { useState, type FormEvent } from 'react';
import type { DeviceKind, HardwareKind } from '../ros/devices';

/** The kinds the form offers, grouped: what moves, what measures, and the rest. */
const KIND_GROUPS: { label: string; kinds: [HardwareKind, string][] }[] = [
  {
    label: 'モーター',
    kinds: [
      ['motor', 'DC モーター'],
      ['servo', 'サーボ'],
      ['stepper', 'ステッピングモーター'],
      ['bldc_motor', 'BLDC モーター'],
      ['linear_actuator', 'リニアアクチュエーター'],
      ['diff_drive', '差動二輪'],
    ],
  },
  {
    label: 'センサー',
    kinds: [
      ['sensor', '距離センサー'],
      ['ultrasonic', '超音波距離センサー'],
      ['imu', 'IMU'],
      ['lidar', 'LiDAR'],
      ['gps', 'GPS'],
      ['thermometer', '温度センサー'],
      ['light_sensor', '照度センサー'],
      ['color_sensor', 'カラーセンサー'],
    ],
  },
  {
    label: 'その他',
    kinds: [
      ['switch', 'スイッチ'],
      ['led', 'LED'],
      ['buzzer', 'ブザー'],
      ['converter', '変換ノード'],
    ],
  },
];

export interface AddDeviceFormProps {
  connected: boolean;
  /** Resolves true when the device was added. */
  onAdd: (kind: DeviceKind, name: string) => Promise<boolean>;
}

export function AddDeviceForm({ connected, onAdd }: AddDeviceFormProps) {
  const [kind, setKind] = useState<DeviceKind>('sensor');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    try {
      if (await onAdd(kind, trimmed)) setName('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="add-device" onSubmit={submit}>
      <select aria-label="種類" value={kind} disabled={!connected} onChange={(e) => setKind(e.target.value as DeviceKind)}>
        {KIND_GROUPS.map((group) => (
          <optgroup key={group.label} label={group.label}>
            {group.kinds.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      <input
        type="text"
        aria-label="名前"
        placeholder="例: rear"
        value={name}
        disabled={!connected}
        onChange={(e) => setName(e.target.value)}
      />
      <button type="submit" disabled={!connected || busy}>
        追加
      </button>
    </form>
  );
}
