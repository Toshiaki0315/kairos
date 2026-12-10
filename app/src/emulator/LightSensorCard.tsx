import { useEffect, useMemo, useRef, useState } from 'react';
import { deviceNode, lightSensorTopic } from '../ros/devices';
import { MessageTypes, type Float32Message } from '../ros/graph';
import type { RosClient } from '../ros/types';
import { errorMessage } from './errors';
import { LatestValueSender } from './LatestValueSender';
import { RemapEditor } from './RemapEditor';
import { useDeviceTopic } from './useDeviceTopic';

const DEFAULT_ILLUMINANCE = 500;
const MIN_ILLUMINANCE = 0;
const MAX_ILLUMINANCE = 1000;
const STEP = 10;

export interface LightSensorCardProps {
  client: RosClient;
  name: string;
  connected: boolean;
  onError: (message: string) => void;
  onRemove: () => void;
}

/** Slider and reading of one virtual light sensor (/light_sensors/<name>), in lux. */
export function LightSensorCard({ client, name, connected, onError, onRemove }: LightSensorCardProps) {
  const node = deviceNode('light_sensor', name);
  const [topic, remap] = useDeviceTopic(client, node, lightSensorTopic(name), connected, onError);
  const [illuminance, setIlluminance] = useState(DEFAULT_ILLUMINANCE);
  // A reading belongs to the topic it came from, so remapping shows "—" until the new topic speaks.
  const [reading, setReading] = useState<{ topic: string; value: number } | null>(null);
  const measured = reading?.topic === topic ? reading.value : null;

  const sender = useMemo(
    () =>
      new LatestValueSender<number>(
        (value) => client.setParameter(node, 'illuminance', value),
        (e) => onError(e.message),
      ),
    [client, node, onError],
  );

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
      .getParameter(node, 'illuminance')
      .then((value) => {
        if (!cancelled && !touched.current && typeof value === 'number') setIlluminance(value);
      })
      .catch((e: unknown) => {
        if (!cancelled) onError(errorMessage(e));
      });
    return () => {
      cancelled = true;
    };
  }, [client, connected, node, onError]);

  return (
    <section className="device" aria-label={`照度センサー ${name}`}>
      <div className="device-header">
        <h3>
          照度センサー <code>{node}</code>
        </h3>
        <button type="button" className="remove" disabled={!connected} aria-label={`照度センサー ${name} を削除`} onClick={onRemove}>
          削除
        </button>
      </div>
      <label className="slider-row">
        <input
          type="range"
          min={MIN_ILLUMINANCE}
          max={MAX_ILLUMINANCE}
          step={STEP}
          value={illuminance}
          disabled={!connected}
          aria-label={`照度センサー ${name} の明るさ`}
          onChange={(e) => {
            const value = Number(e.target.value);
            touched.current = true;
            setIlluminance(value);
            sender.push(value);
          }}
        />
        <span className="value">{illuminance.toFixed(0)} lx</span>
      </label>
      <p className="reading">
        受信値:{' '}
        <strong data-testid={`measured-illuminance-${name}`}>{measured === null ? '—' : `${measured.toFixed(0)} lx`}</strong>
      </p>
      <RemapEditor device={`照度センサー ${name}`} role="出力トピック" topic={topic} connected={connected} onApply={remap} />
    </section>
  );
}
