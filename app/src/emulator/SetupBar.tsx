import { useState } from 'react';
import type { SetupFileApi } from '../../electron/ipc';
import type { DeviceNames } from '../ros/devices';
import type { RosClient } from '../ros/types';
import { errorMessage } from './errors';
import { applySetup, captureSetup, devicesInSetup, parseSetup, serializeSetup } from './setupFile';

export interface SetupBarProps {
  client: RosClient;
  api: SetupFileApi;
  devices: DeviceNames | null;
  controllerRunning: boolean;
  connected: boolean;
  /** Says what went wrong, or clears it with null. */
  onError: (message: string | null) => void;
  /** Called after a setup was loaded, so the graph can be re-read right away. */
  onLoaded: () => void;
}

const fileName = (path: string) => path.split(/[\\/]/).pop() ?? path;

/**
 * Saves the devices running now with their parameters (which include their wiring) to a file,
 * and loads such a file in their place.
 */
export function SetupBar({ client, api, devices, controllerRunning, connected, onError, onLoaded }: SetupBarProps) {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    onError(null);
    try {
      await task();
    } catch (e) {
      onError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const save = () =>
    run(async () => {
      if (!devices) return;
      const setup = await captureSetup(client, devicesInSetup(devices, controllerRunning));
      const result = await api.save(serializeSetup(setup));
      if (result.ok) setStatus(`保存しました: ${fileName(result.path)}（デバイス ${setup.devices.length} 台）`);
      else if (!('canceled' in result)) onError(`保存できません: ${result.error}`);
    });

  const load = () =>
    run(async () => {
      if (!devices) return;
      const opened = await api.open();
      if (!opened.ok) {
        if (!('canceled' in opened)) onError(`読み込めません: ${opened.error}`);
        return;
      }
      const parsed = parseSetup(opened.text);
      if (!parsed.ok) {
        onError(`読み込めません: ${parsed.error}`);
        return;
      }
      const problems = await applySetup(client, devicesInSetup(devices, controllerRunning), parsed.setup);
      onLoaded();
      const failed = new Set(problems.filter((p) => p.includes('を追加できません')).map((p) => p.split(' を')[0]));
      const loaded = parsed.setup.devices.filter((d) => !failed.has(`${d.kind} ${d.name}`)).length;
      setStatus(`読み込みました: ${fileName(opened.path)}（デバイス ${loaded} 台）`);
      if (problems.length > 0) onError(`一部を読み込めませんでした: ${problems.join('／')}`);
    });

  const disabled = !connected || devices === null || busy;
  return (
    <div className="setup-bar">
      <span className="setup-label">組み合わせ</span>
      <button type="button" disabled={disabled} aria-label="組み合わせを保存" onClick={() => void save()}>
        保存…
      </button>
      <button type="button" disabled={disabled} aria-label="組み合わせを読み込む" onClick={() => void load()}>
        読み込み…
      </button>
      {busy && <span className="setup-status">処理中…</span>}
      {!busy && status && (
        <span role="status" className="setup-status">
          {status}
        </span>
      )}
    </div>
  );
}
