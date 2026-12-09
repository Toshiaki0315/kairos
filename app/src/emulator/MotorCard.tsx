import { useEffect, useState } from 'react';
import { deviceNode, motorTopic } from '../ros/devices';
import { MessageTypes, type TwistMessage } from '../ros/graph';
import type { RosClient } from '../ros/types';
import { MotorWheel } from './MotorWheel';
import { describeMotion } from './motor';

export interface MotorCardProps {
  client: RosClient;
  name: string;
  connected: boolean;
  onRemove: () => void;
}

/** Wheel of one virtual motor, driven by /motors/<name>/cmd_vel. */
export function MotorCard({ client, name, connected, onRemove }: MotorCardProps) {
  const topic = motorTopic(name);
  const [linearX, setLinearX] = useState(0);

  useEffect(
    () => client.subscribe<TwistMessage>(topic, MessageTypes.twist, (message) => setLinearX(message.linear.x)),
    [client, topic],
  );

  return (
    <section className="device" aria-label={`モーター ${name}`}>
      <div className="device-header">
        <h3>
          モーター <code>{deviceNode('motor', name)}</code>
        </h3>
        <button type="button" className="remove" disabled={!connected} aria-label={`モーター ${name} を削除`} onClick={onRemove}>
          削除
        </button>
      </div>
      <div className="motor">
        <MotorWheel linearX={linearX} />
        <div>
          <p data-testid="motor-motion" className={`motion motion-${describeMotion(linearX)}`}>
            {describeMotion(linearX)}
          </p>
          <p data-testid="motor-speed" className="reading">
            linear.x = {linearX.toFixed(2)}
          </p>
          <p className="reading">
            <code>{topic}</code>
          </p>
        </div>
      </div>
    </section>
  );
}
