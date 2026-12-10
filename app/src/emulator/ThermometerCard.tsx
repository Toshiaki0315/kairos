import { useEffect, useMemo, useRef, useState } from 'react';
import { deviceNode, thermometerTopic } from '../ros/devices';
import { MessageTypes, type Float32Message } from '../ros/graph';
import type { RosClient } from '../ros/types';
import { errorMessage } from './errors';
import { LatestValueSender } from './LatestValueSender';
import { RemapEditor } from './RemapEditor';
import { useDeviceTopic } from './useDeviceTopic';

const DEFAULT_TEMPERATURE = 20;
const MIN_TEMPERATURE = -20;
const MAX_TEMPERATURE = 60;

export interface ThermometerCardProps {
  client: RosClient;
  name: string;
  connected: boolean;
  onError: (message: string) => void;
  onRemove: () => void;
}

/** Slider and reading of one virtual thermometer (/thermometers/<name>). */
export function ThermometerCard({ client, name, connected, onError, onRemove }: ThermometerCardProps) {
  const node = deviceNode('thermometer', name);
  const [topic, remap] = useDeviceTopic(client, node, thermometerTopic(name), connected, onError);
  const [temperature, setTemperature] = useState(DEFAULT_TEMPERATURE);
  // A reading belongs to the topic it came from, so remapping shows "—" until the new topic speaks.
  const [reading, setReading] = useState<{ topic: string; value: number } | null>(null);
  const measured = reading?.topic === topic ? reading.value : null;

  const sender = useMemo(
    () =>
      new LatestValueSender<number>(
        (value) => client.setParameter(node, 'temperature', value),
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
      .getParameter(node, 'temperature')
      .then((value) => {
        if (!cancelled && !touched.current && typeof value === 'number') setTemperature(value);
      })
      .catch((e: unknown) => {
        if (!cancelled) onError(errorMessage(e));
      });
    return () => {
      cancelled = true;
    };
  }, [client, connected, node, onError]);

  return (
    <section className="device" aria-label={`温度センサー ${name}`}>
      <div className="device-header">
        <h3>
          温度センサー <code>{node}</code>
        </h3>
        <button type="button" className="remove" disabled={!connected} aria-label={`温度センサー ${name} を削除`} onClick={onRemove}>
          削除
        </button>
      </div>
      <label className="slider-row">
        <input
          type="range"
          min={MIN_TEMPERATURE}
          max={MAX_TEMPERATURE}
          step={1}
          value={temperature}
          disabled={!connected}
          aria-label={`温度センサー ${name} の温度`}
          onChange={(e) => {
            const value = Number(e.target.value);
            touched.current = true;
            setTemperature(value);
            sender.push(value);
          }}
        />
        <span className="value">{temperature.toFixed(0)} °C</span>
      </label>
      <p className="reading">
        受信値:{' '}
        <strong data-testid={`measured-temperature-${name}`}>{measured === null ? '—' : `${measured.toFixed(1)} °C`}</strong>
      </p>
      <RemapEditor device={`温度センサー ${name}`} role="出力トピック" topic={topic} connected={connected} onApply={remap} />
    </section>
  );
}
