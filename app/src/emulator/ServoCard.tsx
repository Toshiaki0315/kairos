import { useEffect, useState } from 'react';
import { deviceNode, servoTopic } from '../ros/devices';
import { MessageTypes, type Float32Message } from '../ros/graph';
import type { RosClient } from '../ros/types';
import { RemapEditor } from './RemapEditor';
import { useDeviceTopic } from './useDeviceTopic';

/** Matches the node: a hobby servo turns between its end stops and starts centred. */
const MIN_ANGLE = 0;
const MAX_ANGLE = 180;
const START_ANGLE = 90;

export interface ServoCardProps {
  client: RosClient;
  name: string;
  connected: boolean;
  onError: (message: string) => void;
  onRemove: () => void;
}

/** Arm of one virtual servo (/servos/<name>), turned to the angle on its input topic. */
export function ServoCard({ client, name, connected, onError, onRemove }: ServoCardProps) {
  const node = deviceNode('servo', name);
  const [topic, remap] = useDeviceTopic(client, node, servoTopic(name), connected, onError);
  // Tagged with its topic, so a remap shows "—" until the new topic speaks.
  const [input, setInput] = useState<{ topic: string; value: number } | null>(null);
  const received = input?.topic === topic ? input.value : null;
  const angle = received === null ? START_ANGLE : Math.min(Math.max(received, MIN_ANGLE), MAX_ANGLE);
  const clamped = received !== null && angle !== received;

  useEffect(
    () =>
      client.subscribe<Float32Message>(topic, MessageTypes.float32, (message) =>
        setInput({ topic, value: message.data }),
      ),
    [client, topic],
  );

  return (
    <section className="device" aria-label={`サーボ ${name}`}>
      <div className="device-header">
        <h3>
          サーボ <code>{node}</code>
        </h3>
        <button type="button" className="remove" disabled={!connected} aria-label={`サーボ ${name} を削除`} onClick={onRemove}>
          削除
        </button>
      </div>
      <div className="servo">
        <svg viewBox="0 0 120 70" width="120" height="70" aria-hidden="true">
          <path className="servo-dial" d="M 10 60 A 50 50 0 0 1 110 60 Z" />
          {/* 0° points right, 90° up, 180° left; SVG turns clockwise, hence the minus. */}
          <line data-testid="servo-arm" className="servo-arm" x1="60" y1="60" x2="105" y2="60" transform={`rotate(${-angle} 60 60)`} />
          <circle className="servo-hub" cx="60" cy="60" r="5" />
        </svg>
        <p data-testid="servo-angle" className="reading">
          {received === null
            ? `角度: — （待機中は ${START_ANGLE}°）`
            : `角度: ${angle.toFixed(0)}°${clamped ? `（${received.toFixed(1)} を受信、範囲外）` : ''}`}
        </p>
      </div>
      <RemapEditor device={`サーボ ${name}`} role="入力トピック" topic={topic} connected={connected} onApply={remap} />
    </section>
  );
}
