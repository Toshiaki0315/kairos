import { useEffect, useMemo, useRef, useState } from 'react';
import { deviceNode, sensorTopic } from '../ros/devices';
import { MessageTypes, type Float32Message } from '../ros/graph';
import type { RosClient } from '../ros/types';
import { errorMessage } from './errors';
import { LatestValueSender } from './LatestValueSender';
import { RemapEditor } from './RemapEditor';
import { useDeviceTopic } from './useDeviceTopic';

const DEFAULT_DISTANCE = 50;

export interface SensorCardProps {
  client: RosClient;
  name: string;
  connected: boolean;
  onError: (message: string) => void;
  onRemove: () => void;
}

/** Slider and reading of one virtual distance sensor (/sensors/<name>). */
export function SensorCard({ client, name, connected, onError, onRemove }: SensorCardProps) {
  const node = deviceNode('sensor', name);
  const [topic, remap] = useDeviceTopic(client, node, sensorTopic(name), connected, onError);
  const [distance, setDistance] = useState(DEFAULT_DISTANCE);
  // A reading belongs to the topic it came from, so remapping shows "—" until the new topic speaks.
  const [reading, setReading] = useState<{ topic: string; value: number } | null>(null);
  const measured = reading?.topic === topic ? reading.value : null;

  const sender = useMemo(
    () =>
      new LatestValueSender<number>(
        (value) => client.setParameter(node, 'distance', value),
        (e) => onError(e.message),
      ),
    [client, node, onError],
  );

  // roslib queues subscriptions until connected and restores them after reconnecting.
  useEffect(
    () =>
      client.subscribe<Float32Message>(topic, MessageTypes.float32, (message) =>
        setReading({ topic, value: message.data }),
      ),
    [client, topic],
  );

  // Whether the value was set here since the node was last asked for its own. The answer is
  // older than that, so it must not put the control back.
  const touched = useRef(false);

  // Reflect the node's current parameter, which may differ from the default.
  useEffect(() => {
    if (!connected) return;
    let cancelled = false;
    touched.current = false;
    client
      .getParameter(node, 'distance')
      .then((value) => {
        if (!cancelled && !touched.current && typeof value === 'number') setDistance(value);
      })
      .catch((e: unknown) => {
        if (!cancelled) onError(errorMessage(e));
      });
    return () => {
      cancelled = true;
    };
  }, [client, connected, node, onError]);

  return (
    <section className="device" aria-label={`距離センサー ${name}`}>
      <div className="device-header">
        <h3>
          距離センサー <code>{node}</code>
        </h3>
        <button type="button" className="remove" disabled={!connected} aria-label={`距離センサー ${name} を削除`} onClick={onRemove}>
          削除
        </button>
      </div>
      <label className="slider-row">
        <input
          type="range"
          min={0}
          max={100}
          step={1}
          value={distance}
          disabled={!connected}
          aria-label={`距離センサー ${name} の距離`}
          onChange={(e) => {
            const value = Number(e.target.value);
            touched.current = true;
            setDistance(value);
            sender.push(value);
          }}
        />
        <span className="value">{distance.toFixed(0)} cm</span>
      </label>
      <p className="reading">
        受信値:{' '}
        <strong data-testid={`measured-distance-${name}`}>{measured === null ? '—' : `${measured.toFixed(1)} cm`}</strong>
      </p>
      <RemapEditor device={`距離センサー ${name}`} role="出力トピック" topic={topic} connected={connected} onApply={remap} />
    </section>
  );
}
