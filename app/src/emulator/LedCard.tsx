import { useEffect, useState, type CSSProperties } from 'react';
import { COLOR_CSS, COLOR_LABELS, LED_COLORS, type ColorName } from '../ros/colors';
import { deviceNode, ledLightTopic, ledTopic } from '../ros/devices';
import { MessageTypes, type BoolMessage } from '../ros/graph';
import type { RosClient } from '../ros/types';
import { RemapEditor } from './RemapEditor';
import { useDeviceTopic } from './useDeviceTopic';
import { useStringParameter } from './useStringParameter';

type LedColor = (typeof LED_COLORS)[number];
const isLedColor = (value: unknown): value is LedColor => (LED_COLORS as readonly unknown[]).includes(value);

export interface LedCardProps {
  client: RosClient;
  name: string;
  connected: boolean;
  onError: (message: string) => void;
  onRemove: () => void;
}

/** Lamp of one virtual LED (/leds/<name>), lit in its color while its input topic says true. */
export function LedCard({ client, name, connected, onError, onRemove }: LedCardProps) {
  const node = deviceNode('led', name);
  const [topic, remap] = useDeviceTopic(client, node, ledTopic(name), connected, onError);
  // Tagged with its topic, so a remap turns the lamp off until the new topic speaks.
  const [input, setInput] = useState<{ topic: string; on: boolean } | null>(null);
  const on = input?.topic === topic && input.on;
  const [color, setColor] = useStringParameter<LedColor>(client, node, 'color', 'red', isLedColor, connected, onError);
  const lampStyle = { '--lamp': COLOR_CSS[color as ColorName] } as CSSProperties;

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
      <div className="led" style={lampStyle}>
        <span className={`led-lamp${on ? ' on' : ''}`} data-testid="led-lamp" data-color={color} aria-hidden="true" />
        <p data-testid="led-state" className={`led-state${on ? ' on' : ''}`}>
          {on ? '点灯' : '消灯'}
        </p>
        <select
          className="led-color"
          aria-label={`LED ${name} の色`}
          value={color}
          disabled={!connected}
          onChange={(e) => void setColor(e.target.value as LedColor)}
        >
          {LED_COLORS.map((c) => (
            <option key={c} value={c}>
              {COLOR_LABELS[c]}
            </option>
          ))}
        </select>
      </div>
      <p className="device-note">
        光（点灯中は色、消灯中は黒）を送るトピック <code>{ledLightTopic(name)}</code>
      </p>
      <RemapEditor device={`LED ${name}`} role="入力トピック" topic={topic} connected={connected} onApply={remap} />
    </section>
  );
}
