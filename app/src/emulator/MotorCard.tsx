import { useEffect, useMemo, useRef, useState } from 'react';
import { deviceNode, motorSpeedTopic, motorTopic } from '../ros/devices';
import { MessageTypes, type Float32Message, type TwistMessage } from '../ros/graph';
import type { RosClient } from '../ros/types';
import { MotorWheel } from './MotorWheel';
import { LatestValueSender } from './LatestValueSender';
import { describeMotion, isSignalLost } from './motor';
import { AccelerationLimit } from './ImperfectionSliders';
import { RemapEditor } from './RemapEditor';
import { useDeviceTopic } from './useDeviceTopic';

const SIGNAL_CHECK_MS = 100;
/** The motor says its speed every 0.1 s; after this long without one, it is not known any more. */
const SPEED_FRESH_MS = 1000;
/** The motor node's default cmd_timeout (s): it stops by itself after this long without a command. */
const DEFAULT_CMD_TIMEOUT = 0.5;

export interface MotorCardProps {
  client: RosClient;
  name: string;
  connected: boolean;
  onError: (message: string) => void;
  onRemove: () => void;
}

/** Wheel of one virtual motor, driven by /motors/<name>/cmd_vel. */
export function MotorCard({ client, name, connected, onError, onRemove }: MotorCardProps) {
  const node = deviceNode('motor', name);
  const [topic, remap] = useDeviceTopic(client, node, motorTopic(name), connected, onError);
  // The last command, tagged with its topic so that a remapped motor waits for its new topic.
  const [command, setCommand] = useState<{ topic: string; linearX: number; at: number } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  // What the motor node itself says it does, e.g. 0 after its watchdog stopped it.
  const [actual, setActual] = useState<{ speed: number; at: number } | null>(null);
  // How long the motor goes on without a command before it stops by itself (0 = never).
  const [cmdTimeout, setCmdTimeout] = useState(DEFAULT_CMD_TIMEOUT);
  // Set by the person since the motor was last asked: its older answer must not put the slider back.
  const touched = useRef(false);
  const cmdTimeoutSender = useMemo(
    () =>
      new LatestValueSender<number>(
        (value) => client.setParameter(node, 'cmd_timeout', value),
        (e) => onError(e.message),
      ),
    [client, node, onError],
  );

  useEffect(() => {
    if (!connected) return;
    let cancelled = false;
    touched.current = false;
    // A motor just added may not answer yet; it then keeps the default it starts with.
    client
      .getParameter(node, 'cmd_timeout')
      .catch(() => undefined)
      .then((value) => {
        if (!cancelled && !touched.current && typeof value === 'number') setCmdTimeout(value);
      });
    return () => {
      cancelled = true;
    };
  }, [client, node, connected]);

  useEffect(
    () =>
      client.subscribe<TwistMessage>(topic, MessageTypes.twist, (message) => {
        const at = Date.now();
        setNow(at);
        setCommand({ topic, linearX: message.linear.x, at });
      }),
    [client, topic],
  );

  useEffect(
    () =>
      client.subscribe<Float32Message>(motorSpeedTopic(name), MessageTypes.float32, (message) =>
        setActual({ speed: message.data, at: Date.now() }),
      ),
    [client, name],
  );

  // Like a motor driver's watchdog: without fresh commands the motor is treated as stopped.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), SIGNAL_CHECK_MS);
    return () => clearInterval(timer);
  }, []);

  const current = command?.topic === topic ? command : null;
  // The GUI gives up on the motor when the motor itself does.
  const signalLost = isSignalLost(current?.at ?? null, now, cmdTimeout > 0 ? cmdTimeout * 1000 : Infinity);
  const linearX = signalLost || !current ? 0 : current.linearX;
  const turning = actual && now - actual.at < SPEED_FRESH_MS ? actual.speed : linearX;
  const motion = signalLost ? '信号なし' : describeMotion(linearX);

  return (
    <section className="device" aria-label={`DC モーター ${name}`}>
      <div className="device-header">
        <h3>
          DC モーター <code>{node}</code>
        </h3>
        <button type="button" className="remove" disabled={!connected} aria-label={`DC モーター ${name} を削除`} onClick={onRemove}>
          削除
        </button>
      </div>
      <div className="motor">
        <MotorWheel linearX={turning} />
        <div>
          <p data-testid="motor-motion" className={`motion motion-${motion}`}>
            {motion}
          </p>
          <p data-testid="motor-speed" className="reading">
            linear.x = {linearX.toFixed(2)}
          </p>
          <p data-testid="motor-actual-speed" className="reading">
            実際の速度: {actual === null ? '—' : actual.speed.toFixed(2)}
          </p>
          <RemapEditor device={`DC モーター ${name}`} role="入力トピック" topic={topic} connected={connected} onApply={remap} />
        </div>
      </div>
      <label className="slider-row motor-timeout">
        <span className="slider-label">止まるまで</span>
        <input
          type="range"
          min={0}
          max={5}
          step={0.1}
          value={cmdTimeout}
          disabled={!connected}
          aria-label={`DC モーター ${name} の指令が途切れて止まるまでの時間`}
          title="指令がこの秒数届かないと、モーターが自分で止まる（cmd_timeout、0 は止まらない）"
          onChange={(e) => {
            const value = Number(e.target.value);
            touched.current = true;
            setCmdTimeout(value);
            cmdTimeoutSender.push(value);
          }}
        />
        <span className="value">{cmdTimeout === 0 ? '止まらない' : `${cmdTimeout.toFixed(1)} 秒`}</span>
      </label>
      <AccelerationLimit client={client} node={node} device={`DC モーター ${name}`} connected={connected} onError={onError} />
    </section>
  );
}
