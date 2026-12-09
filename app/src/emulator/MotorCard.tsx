import { useEffect, useRef, useState } from 'react';
import { deviceNode, motorTopic } from '../ros/devices';
import { MessageTypes, type TwistMessage } from '../ros/graph';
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
  const [received, setReceived] = useState(0);
  const lastReceivedAt = useRef<number | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    lastReceivedAt.current = null;
    return client.subscribe<TwistMessage>(topic, MessageTypes.twist, (message) => {
      lastReceivedAt.current = Date.now();
      setNow(lastReceivedAt.current);
      setReceived(message.linear.x);
    });
  }, [client, topic]);

  // Like a motor driver's watchdog: without fresh commands the motor is treated as stopped.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), SIGNAL_CHECK_MS);
    return () => clearInterval(timer);
  }, []);

  const signalLost = isSignalLost(lastReceivedAt.current, now);
  const linearX = signalLost ? 0 : received;
  const motion = signalLost ? '信号なし' : describeMotion(linearX);

  return (
    <section className="device" aria-label={`モーター ${name}`}>
      <div className="device-header">
        <h3>
          モーター <code>{node}</code>
        </h3>
        <button type="button" className="remove" disabled={!connected} aria-label={`モーター ${name} を削除`} onClick={onRemove}>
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
          <RemapEditor device={`モーター ${name}`} role="入力トピック" topic={topic} connected={connected} onApply={remap} />
        </div>
      </div>
    </section>
  );
}
