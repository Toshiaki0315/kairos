import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { MessageTypes, SAFETY_CONTROLLER_NODE, type RangeMessage } from '../ros/graph';
import type { ParameterValue, RosClient } from '../ros/types';
import { errorMessage } from './errors';
import { LatestValueSender } from './LatestValueSender';

const DEFAULT_THRESHOLD = 20;
/** The controller's default sensor_timeout (s): readings older than this are not used. */
const DEFAULT_SENSOR_TIMEOUT = 1.0;
/** How often the card looks again at how old each reading is. */
const AGE_CHECK_MS = 250;
/** A reading younger than this is shown as just arrived, so a sensor sending at 10 Hz does not flicker. */
const JUST_ARRIVED_MS = 500;

/** How long ago a reading arrived, as the card shows it. */
function ageText(ageMs: number): string {
  return ageMs < JUST_ARRIVED_MS ? 'いま' : `${(ageMs / 1000).toFixed(1)} 秒前`;
}
const NO_INPUTS: SensorInput[] = [];
/** The parameters the card sets, none of them changed here yet. */
const UNTOUCHED = { enabled: false, threshold: false, sensor_timeout: false, stop_on_silence: false };

/** A topic the controller reads a distance from. */
export interface SensorInput {
  name: string;
  /** std_msgs/msg/Float32 (cm) or sensor_msgs/msg/Range (m). */
  type: string;
}

/** The latest reading on a sensor topic: what came, in cm (null when out of range), and when. */
interface Reading {
  shown: string;
  cm: number | null;
  receivedAt: number;
}

function readingOf(type: string, message: unknown): Omit<Reading, 'receivedAt'> {
  if (type === MessageTypes.range) {
    const range = (message as RangeMessage).range;
    // rosbridge sends ±inf as null: out of range, nearer or farther cannot be told.
    return range === null ? { shown: '範囲外', cm: null } : { shown: `${range.toFixed(3)} m → ${(range * 100).toFixed(1)} cm`, cm: range * 100 };
  }
  const data = (message as { data: number }).data;
  return { shown: `${data.toFixed(1)} cm`, cm: data };
}

export interface SafetyControllerCardProps {
  client: RosClient;
  connected: boolean;
  /** Whether /safety_controller is in the ROS graph. */
  running: boolean;
  /** The sensor topics the controller reads now, from the ROS graph. */
  inputs?: SensorInput[];
  onKill: () => void;
  onStart: () => void;
  onError: (message: string) => void;
}

const parseTopicList = (text: string) =>
  text
    .split(/[,\s]+/)
    .map((t) => t.trim())
    .filter((t) => t !== '');

/**
 * Controls /safety_controller: on/off, stop threshold, extra wiring, and killing
 * or restarting the node to see what the motors do without it.
 */
export function SafetyControllerCard({
  client,
  connected,
  running,
  inputs = NO_INPUTS,
  onKill,
  onStart,
  onError,
}: SafetyControllerCardProps) {
  const [enabled, setEnabled] = useState(true);
  const [threshold, setThreshold] = useState(DEFAULT_THRESHOLD);
  const [sensorTimeout, setSensorTimeout] = useState(DEFAULT_SENSOR_TIMEOUT);
  const [stopOnSilence, setStopOnSilence] = useState(false);
  const [wiring, setWiring] = useState<{ sensors: string; motors: string; loading?: boolean } | null>(null);
  const live = connected && running;
  // What the person has set since the controller was last asked for its parameters. The answer
  // is older than that, so it must not put the control back.
  const touched = useRef({ ...UNTOUCHED });

  const thresholdSender = useMemo(
    () =>
      new LatestValueSender<number>(
        (value) => client.setParameter(SAFETY_CONTROLLER_NODE, 'threshold', value),
        (e) => onError(e.message),
      ),
    [client, onError],
  );

  const sensorTimeoutSender = useMemo(
    () =>
      new LatestValueSender<number>(
        (value) => client.setParameter(SAFETY_CONTROLLER_NODE, 'sensor_timeout', value),
        (e) => onError(e.message),
      ),
    [client, onError],
  );

  // Reflect the controller's current parameters; a restarted controller starts from its defaults.
  useEffect(() => {
    if (!live) return;
    let cancelled = false;
    touched.current = { ...UNTOUCHED };
    const load = async <T extends ParameterValue>(
      name: keyof typeof UNTOUCHED,
      apply: (value: T) => void,
      isType: (v: unknown) => boolean,
    ) => {
      const value = await client.getParameter(SAFETY_CONTROLLER_NODE, name);
      if (!cancelled && !touched.current[name] && isType(value)) apply(value as T);
    };
    Promise.all([
      load<boolean>('enabled', setEnabled, (v) => typeof v === 'boolean'),
      load<number>('threshold', setThreshold, (v) => typeof v === 'number'),
      load<number>('sensor_timeout', setSensorTimeout, (v) => typeof v === 'number'),
      load<boolean>('stop_on_silence', setStopOnSilence, (v) => typeof v === 'boolean'),
    ]).catch((e: unknown) => {
      if (!cancelled) onError(errorMessage(e));
    });
    return () => {
      cancelled = true;
    };
  }, [client, live, onError]);

  // The graph is read again every few seconds: subscribe again only when the topics change.
  const inputsKey = inputs.map((input) => `${input.name} ${input.type}`).join('\n');
  const [readings, setReadings] = useState<ReadonlyMap<string, Reading>>(new Map());
  useEffect(() => {
    const topics = inputsKey === '' ? [] : inputsKey.split('\n').map((line) => line.split(' '));
    const unsubscribes = topics.map(([name, type]) =>
      client.subscribe<unknown>(name, type, (message) =>
        setReadings((prev) => new Map(prev).set(name, { ...readingOf(type, message), receivedAt: Date.now() })),
      ),
    );
    return () => unsubscribes.forEach((unsubscribe) => unsubscribe());
  }, [client, inputsKey]);

  // A sensor that went quiet keeps its last reading here, but the controller stops using it.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (inputsKey === '') return;
    const timer = setInterval(() => setNow(Date.now()), AGE_CHECK_MS);
    return () => clearInterval(timer);
  }, [inputsKey]);
  const used = (reading: Reading | undefined): reading is Reading =>
    reading !== undefined && now - reading.receivedAt <= sensorTimeout * 1000;

  const nearest = inputs.reduce<string | undefined>((best, input) => {
    const reading = readings.get(input.name);
    const cm = used(reading) ? reading.cm : undefined;
    if (cm === null || cm === undefined) return best;
    const bestCm = best === undefined ? undefined : readings.get(best)?.cm;
    return bestCm === null || bestCm === undefined || cm < bestCm ? input.name : best;
  }, undefined);

  const onSwitch = (name: 'enabled' | 'stop_on_silence', show: (value: boolean) => void, next: boolean) => {
    touched.current[name] = true;
    show(next);
    client.setParameter(SAFETY_CONTROLLER_NODE, name, next).catch((e: unknown) => {
      show(!next);
      onError(errorMessage(e));
    });
  };

  /** Why the controller does not go by this sensor now, if so. */
  const silenceText = (reading: Reading | undefined): string | null => {
    if (used(reading)) return null;
    if (stopOnSilence) return reading ? '途切れている（止める）' : '届いていない（止める）';
    return reading ? '古い（使っていない）' : null;
  };

  const openWiring = async () => {
    const read = async (name: string) => {
      const value = await client.getParameter(SAFETY_CONTROLLER_NODE, name);
      return Array.isArray(value) ? value.join(', ') : '';
    };
    // Editable only once read: applying sets both lists, so a field left empty would clear its list.
    setWiring({ sensors: '', motors: '', loading: true });
    try {
      const [sensors, motors] = await Promise.all([read('extra_sensor_topics'), read('extra_motor_topics')]);
      setWiring((prev) => (prev?.loading ? { sensors, motors, loading: false } : prev));
    } catch (e) {
      // A list that could not be read is not an empty one: the form closes rather than offer to clear it.
      setWiring((prev) => (prev?.loading ? null : prev));
      onError(`結線を読み込めません: ${errorMessage(e)}`);
    }
  };

  const applyWiring = async (e: FormEvent) => {
    e.preventDefault();
    if (!wiring || wiring.loading) return;
    try {
      await client.setParameter(SAFETY_CONTROLLER_NODE, 'extra_sensor_topics', parseTopicList(wiring.sensors));
      await client.setParameter(SAFETY_CONTROLLER_NODE, 'extra_motor_topics', parseTopicList(wiring.motors));
      setWiring(null);
    } catch (error) {
      onError(errorMessage(error));
    }
  };

  return (
    <section className={`device controller ${running ? '' : 'stopped'}`} aria-label="安全制御">
      <div className="device-header">
        <h3>
          安全制御 <code>/{SAFETY_CONTROLLER_NODE}</code>
        </h3>
        {running ? (
          <button type="button" className="remove" disabled={!connected} aria-label="安全制御を停止" onClick={onKill}>
            停止（Kill）
          </button>
        ) : (
          <button type="button" className="primary" disabled={!connected} aria-label="安全制御を起動" onClick={onStart}>
            起動
          </button>
        )}
      </div>

      {!running ? (
        <p className="controller-stopped">
          停止中: モーターに指令が届きません。モーターは「信号なし」になり、安全側（停止）として扱われます。
        </p>
      ) : (
        <>
          <p className="logic">
            <code>
              if 最も近い距離 &lt;= {threshold}
              {stopOnSilence && ' or 途切れたセンサーがある'} → linear.x = 0.0 else 0.5
            </code>
          </p>
          <label className="slider-row">
            <span className="slider-label">しきい値</span>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={threshold}
              disabled={!live}
              aria-label="しきい値"
              onChange={(e) => {
                const value = Number(e.target.value);
                touched.current.threshold = true;
                setThreshold(value);
                thresholdSender.push(value);
              }}
            />
            <span className="value">{threshold.toFixed(0)} cm</span>
          </label>
          <label className="slider-row">
            <span className="slider-label">有効時間</span>
            <input
              type="range"
              min={0.1}
              max={5}
              step={0.1}
              value={sensorTimeout}
              disabled={!live}
              aria-label="センサー値の有効時間"
              title="この秒数より古いセンサー値は使わない（sensor_timeout）"
              onChange={(e) => {
                const value = Number(e.target.value);
                touched.current.sensor_timeout = true;
                setSensorTimeout(value);
                sensorTimeoutSender.push(value);
              }}
            />
            <span className="value">{sensorTimeout.toFixed(1)} 秒</span>
          </label>
          <label className="toggle-row">
            <input
              type="checkbox"
              checked={enabled}
              disabled={!live}
              aria-label="安全制御"
              onChange={(e) => onSwitch('enabled', setEnabled, e.target.checked)}
            />
            {enabled ? `有効（最も近いセンサーが ${threshold} cm 以下で全モーター停止）` : '無効（障害物を無視）'}
          </label>
          <label
            className="toggle-row"
            title="読んでいるセンサーの 1 つでも有効時間のあいだ値が届かなければ、ほかのセンサーが遠くても止める（stop_on_silence）"
          >
            <input
              type="checkbox"
              checked={stopOnSilence}
              disabled={!live}
              onChange={(e) => onSwitch('stop_on_silence', setStopOnSilence, e.target.checked)}
            />
            1 つでも途切れたら止める
          </label>
          {inputs.length === 0 ? (
            <p className="controller-inputs-empty">
              読んでいるセンサーはありません。センサーがないと、道が空いているか分からないので全モーターを止めます。
            </p>
          ) : (
            <>
              <p className="controller-inputs-title">読んでいるセンサー</p>
              <ul className="controller-inputs" aria-label="読んでいるセンサー">
                {inputs.map((input) => (
                  <li key={input.name} aria-label={input.name} className={input.name === nearest ? 'nearest' : undefined}>
                    <code>{input.name}</code>{' '}
                    <span className="input-type">{input.type === MessageTypes.range ? 'Range' : 'Float32'}</span>{' '}
                    <span className="input-value">{readings.get(input.name)?.shown ?? '—'}</span>
                    {readings.has(input.name) && (
                      <span className="input-age" title={`有効時間 ${sensorTimeout.toFixed(1)} 秒を越えると使われない`}>
                        {ageText(now - readings.get(input.name)!.receivedAt)}
                      </span>
                    )}
                    {silenceText(readings.get(input.name)) !== null && (
                      <span className="input-old">{silenceText(readings.get(input.name))}</span>
                    )}
                    {input.name === nearest && <span className="input-nearest">最も近い</span>}
                  </li>
                ))}
              </ul>
            </>
          )}
          {wiring === null ? (
            <div className="remap remap-controller">
              <span className="remap-role">入力</span> <code>/sensors/*/distance</code>・<code>/ultrasonics/*/range</code>
              <button type="button" className="link" disabled={!live} aria-label="安全制御の結線を変更" onClick={openWiring}>
                結線変更
              </button>
              <span className="remap-break" />
              <span className="remap-role">出力</span> <code>/motors/*/cmd_vel</code>・<code>/diff_drives/*/cmd_vel</code>
            </div>
          ) : (
            <form className="wiring" onSubmit={applyWiring}>
              <label>
                追加の入力トピック
                <input
                  type="text"
                  aria-label="追加の入力トピック"
                  placeholder="例: /my_custom_distance"
                  value={wiring.sensors}
                  spellCheck={false}
                  disabled={wiring.loading}
                  onChange={(e) => setWiring({ ...wiring, sensors: e.target.value })}
                />
              </label>
              <label>
                追加の出力トピック
                <input
                  type="text"
                  aria-label="追加の出力トピック"
                  placeholder="例: /custom/cmd_vel"
                  value={wiring.motors}
                  spellCheck={false}
                  disabled={wiring.loading}
                  onChange={(e) => setWiring({ ...wiring, motors: e.target.value })}
                />
              </label>
              <div className="wiring-actions">
                <button type="submit" disabled={!live || wiring.loading}>
                  結線を適用
                </button>
                <button type="button" onClick={() => setWiring(null)}>
                  キャンセル
                </button>
              </div>
            </form>
          )}
        </>
      )}
    </section>
  );
}
