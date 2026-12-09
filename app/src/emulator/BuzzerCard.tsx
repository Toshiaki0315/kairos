import { useEffect, useState } from 'react';
import { buzzerTopic, deviceNode } from '../ros/devices';
import { MessageTypes, type BoolMessage } from '../ros/graph';
import type { RosClient } from '../ros/types';
import { RemapEditor } from './RemapEditor';
import { useDeviceTopic } from './useDeviceTopic';

export interface BuzzerCardProps {
  client: RosClient;
  name: string;
  connected: boolean;
  onError: (message: string) => void;
  onRemove: () => void;
}

/**
 * One virtual buzzer (/buzzers/<name>), sounding while its input topic says true. It is shown,
 * not heard: a beeping app would get in the way in a classroom.
 */
export function BuzzerCard({ client, name, connected, onError, onRemove }: BuzzerCardProps) {
  const node = deviceNode('buzzer', name);
  const [topic, remap] = useDeviceTopic(client, node, buzzerTopic(name), connected, onError);
  // Tagged with its topic, so a remap silences it until the new topic speaks.
  const [input, setInput] = useState<{ topic: string; on: boolean } | null>(null);
  const on = input?.topic === topic && input.on;

  useEffect(
    () => client.subscribe<BoolMessage>(topic, MessageTypes.bool, (message) => setInput({ topic, on: message.data })),
    [client, topic],
  );

  return (
    <section className="device" aria-label={`ブザー ${name}`}>
      <div className="device-header">
        <h3>
          ブザー <code>{node}</code>
        </h3>
        <button type="button" className="remove" disabled={!connected} aria-label={`ブザー ${name} を削除`} onClick={onRemove}>
          削除
        </button>
      </div>
      <div className="buzzer">
        <span className={`buzzer-icon${on ? ' on' : ''}`} aria-hidden="true">
          🔔
        </span>
        <p data-testid="buzzer-state" className={`buzzer-state${on ? ' on' : ''}`}>
          {on ? '鳴っている（ピー）' : '静か'}
        </p>
      </div>
      <RemapEditor device={`ブザー ${name}`} role="入力トピック" topic={topic} connected={connected} onApply={remap} />
    </section>
  );
}
