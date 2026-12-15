import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { SAMPLES } from '../emulator/samples';
import type { RosGraph } from '../ros/rosGraph';
import type { RosClient } from '../ros/types';
import { TF_MESSAGE_TYPE, TF_STATIC_TOPIC, applyTfMessage, type TfMessage, type TfTree } from '../ros/tf';
import type { ParameterValue, ServiceCall } from '../ros/types';
import type { Tested } from '../workbench/useTrials';
import {
  EMERGENCY_STOP_TOPIC,
  MISSION_GROUPS,
  MISSIONS,
  controllerRunning,
  parameterKey,
  watchedParameters,
  watchedTopics,
  type Sample,
} from './missions';

export const MISSION_STORAGE_KEY = 'kairos.missions.completed';
const CHECK_INTERVAL_MS = 250;
/** Parameters change only when someone sets them: a read each second is enough. */
const PARAMETER_INTERVAL_MS = 1_000;

function loadCompleted(): Set<string> {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(MISSION_STORAGE_KEY) ?? '[]');
    const known = new Set(MISSIONS.map((m) => m.id));
    return new Set(Array.isArray(stored) ? stored.filter((id) => known.has(id)) : []);
  } catch {
    return new Set();
  }
}

function saveCompleted(completed: ReadonlySet<string>): void {
  if (completed.size === 0) localStorage.removeItem(MISSION_STORAGE_KEY);
  else localStorage.setItem(MISSION_STORAGE_KEY, JSON.stringify(MISSIONS.map((m) => m.id).filter((id) => completed.has(id))));
}

export interface MissionPanelProps {
  client: RosClient;
  /** null while disconnected: nothing is checked then. */
  graph: RosGraph | null;
  /** Calls answered in the service tab while this panel is shown. */
  serviceCalls?: readonly ServiceCall[];
  /** Trials and sweeps that ended while this panel is shown. */
  tests?: readonly Tested[];
  /** Opens a sample in place of the devices running; missing where samples cannot be opened. */
  onOpenSample?: (id: string) => void;
}

const NO_CALLS: readonly ServiceCall[] = [];
const NO_TESTS: readonly Tested[] = [];

/**
 * Shows the learning missions and checks them against the live graph and the messages on the
 * devices' topics. A mission stays completed once its goal was met, also across restarts.
 */
export function MissionPanel({ client, graph, serviceCalls = NO_CALLS, tests = NO_TESTS, onOpenSample }: MissionPanelProps) {
  const [completed, setCompleted] = useState<ReadonlySet<string>>(loadCompleted);
  const [selectedId, setSelectedId] = useState(MISSIONS[0].id);
  const [hintsShown, setHintsShown] = useState(0);
  // Opening a sample replaces the devices running, so it is asked once more first.
  const [askingSample, setAskingSample] = useState(false);
  const latest = useRef(new Map<string, Sample>());
  const first = useRef(new Map<string, Sample>());
  const staticFrames = useRef<TfTree>(new Map());
  const parameters = useRef<ReadonlyMap<string, ParameterValue>>(new Map());

  // A key rather than the topic list, so an unchanged graph does not resubscribe.
  // Topic and type names never contain "|" or ",".
  const topicsKey = graph ? watchedTopics(graph).map((t) => `${t.name}|${t.type}`).join(',') : '';
  useEffect(() => {
    if (topicsKey === '') return;
    const unsubscribes = topicsKey.split(',').map((entry) => {
      const [name, type] = entry.split('|');
      return client.subscribe(name, type, (message) => {
        const sample = { message, receivedAt: Date.now() };
        latest.current.set(name, sample);
        if (!first.current.has(name)) first.current.set(name, sample);
      });
    });
    return () => unsubscribes.forEach((unsubscribe) => unsubscribe());
  }, [client, topicsKey]);

  // The controller keeps the last /emergency_stop it got, and a new one starts with the brake off.
  // So the value sent to one that is gone is forgotten here too, or it would hold later missions back.
  const controllerGone = graph !== null && !controllerRunning(graph);
  useEffect(() => {
    if (!controllerGone) return;
    latest.current.delete(EMERGENCY_STOP_TOPIC);
    first.current.delete(EMERGENCY_STOP_TOPIC);
  }, [controllerGone]);

  // /tf_static is gathered, not kept as the latest message: each publisher sends its frames once.
  useEffect(
    () =>
      client.subscribe<TfMessage>(
        TF_STATIC_TOPIC,
        TF_MESSAGE_TYPE,
        (message) => {
          staticFrames.current = applyTfMessage(staticFrames.current, message, Date.now(), true);
        },
        { latched: true },
      ),
    [client],
  );

  // Same key idea as the topics. Only the values of the parameters watched now are kept.
  const parametersKey = graph ? watchedParameters(graph).map(parameterKey).join(',') : '';
  useEffect(() => {
    if (parametersKey === '') {
      parameters.current = new Map();
      return;
    }
    const watched = parametersKey.split(',').map((key) => {
      const at = key.lastIndexOf(':');
      return { key, node: key.slice(0, at), name: key.slice(at + 1) };
    });
    let active = true;
    let reading = false;
    const read = async () => {
      if (reading) return;
      reading = true;
      const values = await Promise.all(
        watched.map(({ node, name }) => client.getParameter(node, name).catch(() => undefined)),
      );
      reading = false;
      if (!active) return;
      const next = new Map<string, ParameterValue>();
      watched.forEach(({ key }, i) => {
        const value = values[i];
        if (value !== undefined) next.set(key, value);
      });
      parameters.current = next;
    };
    void read();
    const timer = setInterval(() => void read(), PARAMETER_INTERVAL_MS);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [client, parametersKey]);

  const check = useEffectEvent(() => {
    if (!graph) return;
    const snapshot = {
      graph,
      latest: latest.current,
      first: first.current,
      staticFrames: staticFrames.current,
      parameters: parameters.current,
      serviceCalls,
      tests,
      now: Date.now(),
    };
    const newlyDone = MISSIONS.filter((m) => !completed.has(m.id) && m.isComplete(snapshot));
    if (newlyDone.length === 0) return;
    const next = new Set([...completed, ...newlyDone.map((m) => m.id)]);
    setCompleted(next);
    saveCompleted(next);
  });
  useEffect(() => {
    const timer = setInterval(() => check(), CHECK_INTERVAL_MS);
    return () => clearInterval(timer);
  }, []);

  const select = (id: string) => {
    setSelectedId(id);
    setHintsShown(0);
    setAskingSample(false);
  };

  const reset = () => {
    const none = new Set<string>();
    setCompleted(none);
    saveCompleted(none);
  };

  const index = MISSIONS.findIndex((m) => m.id === selectedId);
  const mission = MISSIONS[index];
  const done = completed.has(mission.id);
  const nextUnfinished = [...MISSIONS.slice(index + 1), ...MISSIONS.slice(0, index)].find((m) => !completed.has(m.id));
  const sample = onOpenSample && SAMPLES.find((s) => s.id === mission.sample);

  return (
    <section className="missions" aria-label="ミッション">
      <div className="mission-bar">
        <div className="mission-picker">
          <label>
            <span>ミッション</span>
            <select aria-label="ミッションを選ぶ" value={selectedId} onChange={(e) => select(e.target.value)}>
              {MISSION_GROUPS.map((group) => (
                <optgroup key={group.title} label={group.title}>
                  {group.missions.map((id) => {
                    const i = MISSIONS.findIndex((m) => m.id === id);
                    return (
                      <option key={id} value={id}>
                        {`${i + 1}. ${MISSIONS[i].title}${completed.has(id) ? '（達成）' : ''}`}
                      </option>
                    );
                  })}
                </optgroup>
              ))}
            </select>
          </label>
          <button
            type="button"
            aria-label="前のミッションを選ぶ"
            disabled={index === 0}
            onClick={() => select(MISSIONS[index - 1].id)}
          >
            ‹ 前へ
          </button>
          <button
            type="button"
            aria-label="次のミッションを選ぶ"
            disabled={index === MISSIONS.length - 1}
            onClick={() => select(MISSIONS[index + 1].id)}
          >
            次へ ›
          </button>
        </div>
        <span className="mission-progress">
          達成 {completed.size} / {MISSIONS.length}
        </span>
        <button type="button" className="mission-reset" disabled={completed.size === 0} onClick={reset}>
          記録を消す
        </button>
      </div>
      <section className={`mission-detail${done ? ' done' : ''}`} aria-label="選択中のミッション">
        <div className="mission-heading">
          <h3>
            ミッション {index + 1}: {mission.title}
          </h3>
          <span className="mission-status" aria-live="polite">
            {done ? '達成！' : '挑戦中'}
          </span>
        </div>
        <p className="mission-goal">{mission.goal}</p>
        {sample && askingSample && (
          <div className="mission-sample-confirm">
            <span>いま動いているデバイスは、サンプルのデバイスと入れ替わります。</span>
            <button
              type="button"
              className="primary"
              onClick={() => {
                setAskingSample(false);
                onOpenSample(sample.id);
              }}
            >
              入れ替えて開く
            </button>
            <button type="button" onClick={() => setAskingSample(false)}>
              やめる
            </button>
          </div>
        )}
        {hintsShown > 0 && (
          <ul className="mission-hints">
            {mission.hints.slice(0, hintsShown).map((hint) => (
              <li key={hint}>{hint}</li>
            ))}
          </ul>
        )}
        <div className="mission-actions">
          {sample && !askingSample && (
            <button type="button" onClick={() => setAskingSample(true)}>
              サンプル「{sample.title}」を開く
            </button>
          )}
          {hintsShown < mission.hints.length && (
            <button type="button" onClick={() => setHintsShown(hintsShown + 1)}>
              ヒントを見る ({hintsShown + 1}/{mission.hints.length})
            </button>
          )}
          {done && nextUnfinished && (
            <button type="button" className="primary" onClick={() => select(nextUnfinished.id)}>
              次のミッションへ
            </button>
          )}
        </div>
        {done && (
          <p className="mission-learn">
            <strong>わかったこと:</strong> {mission.learn}
          </p>
        )}
      </section>
    </section>
  );
}
