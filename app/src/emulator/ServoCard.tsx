import { useEffect, useState } from 'react';
import { deviceNode, servoPositionTopic, servoTopic } from '../ros/devices';
import { MessageTypes, type Float32Message } from '../ros/graph';
import { fixed, orNaN } from '../ros/numbers';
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

/**
 * Arm of one virtual servo (/servos/<name>). The arm shows the angle the servo reports on its
 * position topic; the command on the input topic is shown next to it, so the two can be compared.
 */
export function ServoCard({ client, name, connected, onError, onRemove }: ServoCardProps) {
  const node = deviceNode('servo', name);
  const [topic, remap] = useDeviceTopic(client, node, servoTopic(name), connected, onError);
  // Tagged with its topic, so a remap shows "—" until the new topic speaks.
  const [input, setInput] = useState<{ topic: string; value: number } | null>(null);
  const command = input?.topic === topic ? input.value : null;
  const outOfRange = command !== null && (command < MIN_ANGLE || command > MAX_ANGLE);
  const [position, setPosition] = useState<number | null>(null);
  // Until the servo reports an angle, draw the arm where a servo starts.
  const angle = position === null || Number.isNaN(position) ? START_ANGLE : position;

  useEffect(
    () =>
      client.subscribe<Float32Message>(topic, MessageTypes.float32, (message) =>
        setInput({ topic, value: orNaN(message.data) }),
      ),
    [client, topic],
  );

  useEffect(
    () =>
      client.subscribe<Float32Message>(servoPositionTopic(name), MessageTypes.float32, (message) =>
        setPosition(orNaN(message.data)),
      ),
    [client, name],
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
        <div>
          <p data-testid="servo-command" className="reading">
            指令: {command === null ? '—' : `${fixed(command, 1, '°')}${outOfRange ? '（範囲外）' : ''}`}
          </p>
          <p data-testid="servo-angle" className="reading">
            実際の角度: {position === null ? '—' : fixed(position, 0, '°')}
          </p>
        </div>
      </div>
      <RemapEditor device={`サーボ ${name}`} role="入力トピック" topic={topic} connected={connected} onApply={remap} />
    </section>
  );
}
