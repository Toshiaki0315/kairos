import { useEffect, useState } from 'react';
import { deviceNode, motorSpeedTopic, motorTopic } from '../ros/devices';
import { MessageTypes, type Float32Message, type TwistMessage } from '../ros/graph';
import type { RosClient } from '../ros/types';
import { MotorWheel } from './MotorWheel';
import { describeMotion, isSignalLost } from './motor';
import { RemapEditor } from './RemapEditor';
import { useDeviceTopic } from './useDeviceTopic';

const SIGNAL_CHECK_MS = 100;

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
  const [actualSpeed, setActualSpeed] = useState<number | null>(null);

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
        setActualSpeed(message.data),
      ),
    [client, name],
  );

  // Like a motor driver's watchdog: without fresh commands the motor is treated as stopped.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), SIGNAL_CHECK_MS);
    return () => clearInterval(timer);
  }, []);

  const current = command?.topic === topic ? command : null;
  const signalLost = isSignalLost(current?.at ?? null, now);
  const linearX = signalLost || !current ? 0 : current.linearX;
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
        <MotorWheel linearX={linearX} />
        <div>
          <p data-testid="motor-motion" className={`motion motion-${motion}`}>
            {motion}
          </p>
          <p data-testid="motor-speed" className="reading">
            linear.x = {linearX.toFixed(2)}
          </p>
          <p data-testid="motor-actual-speed" className="reading">
            実際の速度: {actualSpeed === null ? '—' : actualSpeed.toFixed(2)}
          </p>
          <RemapEditor device={`DC モーター ${name}`} role="入力トピック" topic={topic} connected={connected} onApply={remap} />
        </div>
      </div>
    </section>
  );
}
