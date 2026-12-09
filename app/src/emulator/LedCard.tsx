import { useEffect, useState } from 'react';
import { deviceNode, ledTopic } from '../ros/devices';
import { MessageTypes, type BoolMessage } from '../ros/graph';
import type { RosClient } from '../ros/types';
import { RemapEditor } from './RemapEditor';
import { useDeviceTopic } from './useDeviceTopic';

export interface LedCardProps {
  client: RosClient;
  name: string;
  connected: boolean;
  onError: (message: string) => void;
  onRemove: () => void;
}

/** Lamp of one virtual LED (/leds/<name>), lit while its input topic says true. */
export function LedCard({ client, name, connected, onError, onRemove }: LedCardProps) {
  const node = deviceNode('led', name);
  const [topic, remap] = useDeviceTopic(client, node, ledTopic(name), connected, onError);
  // Tagged with its topic, so a remap turns the lamp off until the new topic speaks.
  const [input, setInput] = useState<{ topic: string; on: boolean } | null>(null);
  const on = input?.topic === topic && input.on;

  useEffect(
    () => client.subscribe<BoolMessage>(topic, MessageTypes.bool, (message) => setInput({ topic, on: message.data })),
    [client, topic],
  );

  return (
    <section className="device" aria-label={`LED ${name}`}>
      <div className="device-header">
        <h3>
          LED <code>{node}</code>
        </h3>
        <button type="button" className="remove" disabled={!connected} aria-label={`LED ${name} を削除`} onClick={onRemove}>
          削除
        </button>
      </div>
      <div className="led">
        <span className={`led-lamp${on ? ' on' : ''}`} aria-hidden="true" />
        <p data-testid="led-state" className={`led-state${on ? ' on' : ''}`}>
          {on ? '点灯' : '消灯'}
        </p>
      </div>
      <RemapEditor device={`LED ${name}`} role="入力トピック" topic={topic} connected={connected} onApply={remap} />
    </section>
  );
}
