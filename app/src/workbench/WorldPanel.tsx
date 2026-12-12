import { useCallback, useMemo, useState } from 'react';
import { REPLAY_PREFIX, type BagApi, type TrialFileApi } from '../../electron/ipc';
import { errorMessage } from '../emulator/errors';
import { addDevice, deviceNode, devicesFromGraph, hasWorld, removeDevice, WORLD_DEVICE } from '../ros/devices';
import type { RosClient } from '../ros/types';
import {
  MAX_PILLAR_RADIUS,
  MAX_PILLARS,
  MIN_PILLAR_RADIUS,
  newPillar,
  NEW_RUN,
  ROOM_HALF_X,
  ROOM_HALF_Y,
  type Pillar,
} from './drivingWorld';
import { noteText, parseNote, recordedBases } from './recording';
import { RecordingSection } from './RecordingSection';
import { readConditions } from './trialConditions';
import { TrialSection } from './TrialSection';
import { useMountedSensors } from './useMountedSensors';
import type { NodeScripts } from './useNodeScripts';
import { useRecordings } from './useRecordings';
import { useReplayStart } from './useReplayStart';
import { useRuns } from './useRuns';
import { useTrials, type Tested } from './useTrials';
import { useWorldPillars } from './useWorldPillars';
import { WorldMap } from './WorldMap';

export interface WorldPanelProps {
  client: RosClient;
  connected: boolean;
  /** Whether the tab is the one shown. */
  active: boolean;
  /** Every node in the graph; null while the graph is not known. */
  nodes: readonly string[] | null;
  /** Called after the world was started or ended, so the graph can be re-read right away. */
  onDevicesChanged?: () => void;
  /** The nodes of the learner's own, which a trial can run. */
  ownNodes?: NodeScripts;
  /** Saves the results of a trial; defaults to the one the KaiRos app provides. */
  trialFiles?: TrialFileApi;
  /** Records and replays; defaults to the one the KaiRos app provides. */
  bags?: BagApi;
  /** Told of each trial and sweep when it has ended. */
  onTested?: (test: Tested) => void;
}

interface NumberFieldProps {
  label: string;
  value: number;
  min: number;
  max: number;
  disabled: boolean;
  onChange: (value: number) => void;
}

/** A number that is passed on as soon as it is one the node takes; until then the field keeps what was typed. */
function NumberField({ label, value, min, max, disabled, onChange }: NumberFieldProps) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      type="number"
      min={min}
      max={max}
      step={0.05}
      value={draft ?? String(Number(value.toFixed(2)))}
      disabled={disabled}
      aria-label={label}
      onChange={(e) => {
        const text = e.target.value;
        const next = Number(text);
        setDraft(text);
        if (text !== '' && next >= min && next <= max) onChange(next);
      }}
      onBlur={() => setDraft(null)}
    />
  );
}

const inCm = (gap: number | null) => (gap === null ? '—' : `${(gap * 100).toFixed(1)} cm`);

/**
 * The driving world: a room with pillars that the diff drives run in and the sensors on them
 * measure. Shows it from above, with how near each base came to a wall or a pillar.
 */
export function WorldPanel({ client, connected, active, nodes, onDevicesChanged, ownNodes, trialFiles = window.kairos?.trial, bags = window.kairos?.bags, onTested }: WorldPanelProps) {
  const [error, setError] = useState<string | null>(null);
  const onError = useCallback((message: string) => setError(message), []);
  const running = nodes !== null && hasWorld(nodes);
  const { diffDrives: bases, ultrasonics, lidars } = devicesFromGraph(nodes ?? []);
  const reading = active && connected && running;
  const [knownPillars, setPillars] = useWorldPillars(client, reading, onError);
  const pillars = knownPillars ?? [];
  const sensors = useMountedSensors(client, ultrasonics, lidars, reading);
  const [runs, restartRuns] = useRuns(client, bases, running);
  const [replayStarts, setReplayStarts] = useState(0);
  const recordings = useRecordings(bags, connected, useCallback(() => setReplayStarts((count) => count + 1), []));
  const { shown } = recordings;
  const replayedBases = useMemo(() => recordedBases(shown?.topics ?? []), [shown]);
  const [replayRuns] = useRuns(client, replayedBases, shown !== null, REPLAY_PREFIX, replayStarts);
  useReplayStart(client, recordings.phase === 'playing');
  const replay = useMemo(() => (shown ? { runs: replayRuns, pillars: parseNote(shown.note).pillars } : undefined), [shown, replayRuns]);
  const trials = useTrials(client, connected, nodes, running ? bases : [], restartRuns, onTested);
  // Moving a pillar or a base during a trial would spoil the run.
  const canChange = connected && !trials.isRunning;

  const run = async (task: () => Promise<void>) => {
    setError(null);
    try {
      await task();
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  const toStart = async () => {
    await Promise.all(bases.map((base) => client.callService(`${deviceNode('diff_drive', base)}/reset`, 'std_srvs/srv/Trigger', {})));
    restartRuns();
  };
  const start = () =>
    run(async () => {
      await addDevice(client, 'world', WORLD_DEVICE);
      // Until now they drove on an endless floor, and may be outside the room.
      await toStart();
      onDevicesChanged?.();
    });
  const end = () =>
    run(async () => {
      await removeDevice(client, 'world', WORLD_DEVICE);
      onDevicesChanged?.();
    });
  const record = () =>
    recordings.record(async () => {
      // All bases go by the same controller; the limit of the acceleration is that of the first.
      const { conditions } = await readConditions(client, bases[0]);
      return noteText({ conditions, pillars });
    });
  const changePillar = (index: number, pillar: Pillar) => {
    setError(null);
    setPillars(pillars.map((p, i) => (i === index ? pillar : p)));
  };

  const alert = error && (
    <p role="alert" className="error-message">
      {error}
    </p>
  );

  if (!running) {
    return (
      <div className="world-intro">
        <p>
          柱のある 6 m × 4 m の部屋を差動二輪が走り、載せた超音波距離センサーと LiDAR が壁と柱までを測ります。実機を作る前に、「この制御で、ぶつからずに止まれるか」を確かめられます。
        </p>
        <p className="device-note">
          「ファイル」メニューの「サンプルを開く」にある「走行テスト」から始めると、車体とセンサーもそろいます。始めると、いまある差動二輪は部屋の中央（出発点）へ戻ります。
        </p>
        <button type="button" disabled={!connected || nodes === null} onClick={() => void start()}>
          走行環境を始める
        </button>
        {alert}
      </div>
    );
  }

  return (
    <div className="world">
      <div className="world-view">
        <WorldMap
          client={client}
          pillars={pillars}
          onMovePillar={changePillar}
          disabled={!canChange}
          bases={bases}
          runs={runs}
          sensors={sensors}
          showSensors={active}
          replay={replay}
        />
        <p className="world-legend">
          <span>
            <span className="world-key truth" /> 実際の位置
          </span>
          <span>
            <span className="world-key odom" /> オドメトリの位置
          </span>
          <span>
            <span className="world-key beams" /> LiDAR の点
          </span>
          <span>
            <span className="world-key cone" /> 超音波の広がり
          </span>
          {replay && (
            <span>
              <span className="world-key replay" /> 記録した走行と、そのときの柱
            </span>
          )}
        </p>
      </div>
      <div className="world-side">
        <div className="world-actions">
          <button type="button" disabled={!canChange || bases.length === 0} onClick={() => void run(toStart)}>
            最初の位置に戻す
          </button>
          <button type="button" disabled={!connected} onClick={() => void end()}>
            走行環境を終える
          </button>
        </div>
        {alert}
        {bases.length === 0 ? (
          <p className="placeholder">Emulator で差動二輪を追加すると、この部屋を走ります。</p>
        ) : (
          <table className="world-results">
            <thead>
              <tr>
                <th scope="col">車体</th>
                <th scope="col">すき間</th>
                <th scope="col">最小</th>
                <th scope="col">衝突</th>
              </tr>
            </thead>
            <tbody>
              {bases.map((base) => {
                const { gap, lowest, hits } = runs[base] ?? NEW_RUN;
                return (
                  <tr key={base} className={hits > 0 ? 'hit' : undefined}>
                    <th scope="row">{base}</th>
                    <td>{gap !== null && gap <= 0 ? '接触' : inCm(gap)}</td>
                    <td>{inCm(lowest)}</td>
                    <td>{hits} 回</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        <p className="device-note">すき間は、車体の縁から最も近い壁か柱まで。最小と衝突の回数は、「最初の位置に戻す」を押してからのもの。実機では得られない値なので、制御には使わない。</p>
        <fieldset className="world-pillars" disabled={!canChange}>
          <legend>柱（m）</legend>
          {pillars.map((pillar, i) => {
            const name = `柱 ${i + 1}`;
            return (
              <div key={i} className="world-pillar-row">
                <span title={name}>{i + 1}</span>
                <label>
                  x
                  <NumberField label={`${name} の x`} value={pillar.x} min={-ROOM_HALF_X} max={ROOM_HALF_X} disabled={!canChange} onChange={(x) => changePillar(i, { ...pillar, x })} />
                </label>
                <label>
                  y
                  <NumberField label={`${name} の y`} value={pillar.y} min={-ROOM_HALF_Y} max={ROOM_HALF_Y} disabled={!canChange} onChange={(y) => changePillar(i, { ...pillar, y })} />
                </label>
                <label>
                  半径
                  <NumberField
                    label={`${name} の半径`}
                    value={pillar.radius}
                    min={MIN_PILLAR_RADIUS}
                    max={MAX_PILLAR_RADIUS}
                    disabled={!canChange}
                    onChange={(radius) => changePillar(i, { ...pillar, radius })}
                  />
                </label>
                <button type="button" className="remove" aria-label={`${name} を削除`} onClick={() => setPillars(pillars.filter((_, j) => j !== i))}>
                  削除
                </button>
              </div>
            );
          })}
          <button type="button" disabled={knownPillars === null || pillars.length >= MAX_PILLARS} onClick={() => setPillars([...pillars, newPillar(pillars)])}>
            柱を追加
          </button>
        </fieldset>
      </div>
      <TrialSection trials={trials} bases={bases} connected={connected} ownNodes={ownNodes} files={trialFiles} />
      {bags && (
        <RecordingSection
          recordings={recordings}
          runs={replayRuns}
          canRecord={connected && bases.length > 0 && knownPillars !== null}
          connected={connected}
          onRecord={() => void record()}
        />
      )}
    </div>
  );
}
