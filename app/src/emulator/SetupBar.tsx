import { useEffect, useEffectEvent, useState } from 'react';
import type { SetupFileApi, SetupMenuCommand, SetupOpenResult } from '../../electron/ipc';
import type { DeviceNames } from '../ros/devices';
import type { RosClient } from '../ros/types';
import { errorMessage } from './errors';
import { SAMPLES } from './samples';
import { applySetup, captureSetup, devicesInSetup, parseSetup, serializeSetup, type Setup } from './setupFile';

export interface SetupBarProps {
  client: RosClient;
  api: SetupFileApi;
  devices: DeviceNames | null;
  controllerRunning: boolean;
  worldRunning: boolean;
  connected: boolean;
  /** Says what went wrong, or clears it with null. */
  onError: (message: string | null) => void;
  /** Called after `setup` was loaded, so the graph can be re-read right away. */
  onLoaded: (setup: Setup) => void;
}

interface Status {
  text: string;
  /** What the sample just opened is, to read before trying it. */
  note?: string;
}

const fileName = (path: string) => path.split(/[\\/]/).pop() ?? path;

/**
 * Carries out the file menu's commands: saves the devices running now with their parameters
 * (which include their wiring) to a file, and loads such a file, or a sample, in their place.
 * Shows only how the last of these went.
 */
export function SetupBar({ client, api, devices, controllerRunning, worldRunning, connected, onError, onLoaded }: SetupBarProps) {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status | null>(null);

  const run = async (task: (current: DeviceNames) => Promise<void>) => {
    onError(null);
    if (!connected || devices === null) {
      onError('ROS 2 につながってから使ってください');
      return;
    }
    if (busy) return;
    setBusy(true);
    try {
      await task(devices);
    } catch (e) {
      onError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  /** Puts `setup` in place of the devices running, then says how many devices it brought. */
  const load = async (current: DeviceNames, setup: Setup, done: (count: number) => Status) => {
    const problems = await applySetup(client, devicesInSetup(current, controllerRunning, worldRunning), setup);
    onLoaded(setup);
    const failed = new Set(problems.filter((p) => p.includes('を追加できません')).map((p) => p.split(' を')[0]));
    setStatus(done(setup.devices.filter((d) => !failed.has(`${d.kind} ${d.name}`)).length));
    if (problems.length > 0) onError(`一部を読み込めませんでした: ${problems.join('／')}`);
  };

  const save = () =>
    run(async (current) => {
      const setup = await captureSetup(client, devicesInSetup(current, controllerRunning, worldRunning));
      const result = await api.save(serializeSetup(setup));
      if (result.ok) setStatus({ text: `保存しました: ${fileName(result.path)}（デバイス ${setup.devices.length} 台）` });
      else if (!('canceled' in result)) onError(`保存できません: ${result.error}`);
    });

  /** Loads a file as the main process read it, or says why it cannot. */
  const loadOpened = async (current: DeviceNames, opened: SetupOpenResult) => {
    if (!opened.ok) {
      if (!('canceled' in opened)) onError(`読み込めません: ${opened.error}`);
      return;
    }
    const parsed = parseSetup(opened.text);
    if (!parsed.ok) {
      onError(`読み込めません: ${parsed.error}`);
      return;
    }
    await load(current, parsed.setup, (count) => ({ text: `読み込みました: ${fileName(opened.path)}（デバイス ${count} 台）` }));
  };

  /** Opens the file the user picks, or `recentPath` from the menu's recent list. */
  const open = (recentPath?: string) =>
    run(async (current) =>
      loadOpened(current, recentPath === undefined ? await api.open() : await api.openRecent(recentPath)),
    );

  const openSample = (id: string) => {
    const sample = SAMPLES.find((s) => s.id === id);
    if (!sample) {
      onError(`サンプル ${id} はありません`);
      return Promise.resolve();
    }
    return run((current) =>
      load(current, sample.setup, (count) => ({
        text: `サンプル「${sample.title}」を読み込みました（デバイス ${count} 台）`,
        note: sample.description,
      })),
    );
  };

  const onMenu = useEffectEvent((command: SetupMenuCommand) => {
    if (command.type === 'save') void save();
    else if (command.type === 'open') void open();
    else if (command.type === 'recent') void open(command.path);
    else void openSample(command.id);
  });

  useEffect(() => api.onMenu((command) => onMenu(command)), [api]);

  const onDropped = useEffectEvent((opened: SetupOpenResult) => void run((current) => loadOpened(current, opened)));
  useEffect(() => api.onDropped((opened) => onDropped(opened)), [api]);

  if (!busy && !status) return null;
  return (
    <div className="setup-bar">
      {busy ? (
        <span className="setup-status">処理中…</span>
      ) : (
        status && (
          <>
            <span role="status" className="setup-status">
              {status.text}
            </span>
            {status.note && <p className="setup-note">{status.note}</p>}
          </>
        )
      )}
    </div>
  );
}
