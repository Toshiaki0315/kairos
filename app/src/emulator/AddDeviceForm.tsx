import { useState, type FormEvent } from 'react';
import type { DeviceKind } from '../ros/devices';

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
        <option value="sensor">距離センサー</option>
        <option value="motor">DC モーター</option>
        <option value="switch">スイッチ</option>
        <option value="led">LED</option>
        <option value="thermometer">温度センサー</option>
        <option value="light_sensor">照度センサー</option>
        <option value="converter">変換ノード</option>
        <option value="servo">サーボ</option>
        <option value="buzzer">ブザー</option>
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
