import { useEffect, useState } from 'react';
import { deviceNode, type HardwareKind } from '../ros/devices';
import { MessageTypes, type Float32Message } from '../ros/graph';
import { fixed, orNaN } from '../ros/numbers';
import type { RosClient } from '../ros/types';
import { RemapEditor } from './RemapEditor';
import { useDeviceTopic } from './useDeviceTopic';
import { useNumberParameter } from './useNumberParameter';

/** What tells one kind of sensor that sends a single number from another. */
export interface ScalarSensor {
  kind: HardwareKind;
  /** What the card calls the kind, e.g. 距離センサー. */
  label: string;
  /** The topic a sensor of that name sends on unless it is remapped. */
  topic: (name: string) => string;
  /** The parameter the slider sets, which also names the reading for the tests. */
  parameter: string;
  /** What the slider sets, in the user's words, e.g. 距離. */
  quantity: string;
  unit: string;
  min: number;
  max: number;
  step: number;
  /** The node's default, shown until its parameter has been read. */
  initial: number;
  /** Decimal places of the received value. */
  readingDigits: number;
}

export interface ScalarSensorCardProps {
  client: RosClient;
  name: string;
  connected: boolean;
  onError: (message: string) => void;
  onRemove: () => void;
}

/** Slider and reading of one virtual sensor that sends a single number as a Float32. */
export function ScalarSensorCard({
  sensor,
  client,
  name,
  connected,
  onError,
  onRemove,
}: ScalarSensorCardProps & { sensor: ScalarSensor }) {
  const { label, parameter, unit } = sensor;
  const device = `${label} ${name}`;
  const node = deviceNode(sensor.kind, name);
  const [topic, remap] = useDeviceTopic(client, node, sensor.topic(name), connected, onError);
  const [value, setValue] = useNumberParameter(client, node, parameter, sensor.initial, connected, onError);
  // A reading belongs to the topic it came from, so remapping shows "—" until the new topic speaks.
  const [reading, setReading] = useState<{ topic: string; value: number } | null>(null);
  const measured = reading?.topic === topic ? reading.value : null;

  // roslib queues subscriptions until connected and restores them after reconnecting.
  useEffect(
    () =>
      client.subscribe<Float32Message>(topic, MessageTypes.float32, (message) =>
        setReading({ topic, value: orNaN(message.data) }),
      ),
    [client, topic],
  );

  return (
    <section className="device" aria-label={device}>
      <div className="device-header">
        <h3>
          {label} <code>{node}</code>
        </h3>
        <button type="button" className="remove" disabled={!connected} aria-label={`${device} を削除`} onClick={onRemove}>
          削除
        </button>
      </div>
      <label className="slider-row">
        <input
          type="range"
          min={sensor.min}
          max={sensor.max}
          step={sensor.step}
          value={value}
          disabled={!connected}
          aria-label={`${device} の${sensor.quantity}`}
          onChange={(e) => setValue(Number(e.target.value))}
        />
        <span className="value">
          {value.toFixed(0)} {unit}
        </span>
      </label>
      <p className="reading">
        受信値:{' '}
        <strong data-testid={`measured-${parameter}-${name}`}>
          {measured === null ? '—' : fixed(measured, sensor.readingDigits, ` ${unit}`)}
        </strong>
      </p>
      <RemapEditor device={device} role="出力トピック" topic={topic} connected={connected} onApply={remap} />
    </section>
  );
}
