import { useEffect, useMemo, useRef, useState } from 'react';
import { deviceNode, ultrasonicTopic } from '../ros/devices';
import { MessageTypes, type RangeMessage } from '../ros/graph';
import type { RosClient } from '../ros/types';
import { errorMessage } from './errors';
import { SensorImperfections } from './ImperfectionSliders';
import { LatestValueSender } from './LatestValueSender';
import { MountAngle, MountEditor, useMount } from './MountEditor';
import { RemapEditor } from './RemapEditor';
import { useDeviceTopic } from './useDeviceTopic';

const NO_BASES: readonly string[] = [];
const DEFAULT_DISTANCE_CM = 100;
const MAX_DISTANCE_CM = 500;
const RADIATION: Record<number, string> = { 0: '超音波（ULTRASOUND）', 1: '赤外線（INFRARED）' };

export interface UltrasonicCardProps {
  client: RosClient;
  name: string;
  connected: boolean;
  /** The diff drives it can be put on. */
  bases?: readonly string[];
  /** Whether the room they run in is there. */
  worldRunning?: boolean;
  onError: (message: string) => void;
  onRemove: () => void;
}

const degrees = (radians: number) => `${((radians * 180) / Math.PI).toFixed(0)}°`;

/**
 * One virtual ultrasonic sensor (/ultrasonics/<name>). The slider sets how far the obstacle is;
 * the card shows the sensor_msgs/Range it sends: the range, and how it was measured.
 */
export function UltrasonicCard({ client, name, connected, bases = NO_BASES, worldRunning = false, onError, onRemove }: UltrasonicCardProps) {
  const node = deviceNode('ultrasonic', name);
  const [topic, remap] = useDeviceTopic(client, node, ultrasonicTopic(name), connected, onError);
  const [mount, setMount] = useMount(client, node, connected, onError);
  const [distance, setDistance] = useState(DEFAULT_DISTANCE_CM);
  // A message belongs to the topic it came from, so remapping shows "—" until the new topic speaks.
  const [reading, setReading] = useState<{ topic: string; message: RangeMessage } | null>(null);
  const message = reading?.topic === topic ? reading.message : null;

  const sender = useMemo(
    () =>
      new LatestValueSender<number>(
        // The parameter is in metres, like Range; the slider in cm, like the distance sensor's.
        (cm) => client.setParameter(node, 'distance', cm / 100),
        (e) => onError(e.message),
      ),
    [client, node, onError],
  );

  useEffect(
    () => client.subscribe<RangeMessage>(topic, MessageTypes.range, (received) => setReading({ topic, message: received })),
    [client, topic],
  );

  // Whether the value was set here since the node was last asked for its own. The answer is
  // older than that, so it must not put the control back.
  const touched = useRef(false);

  useEffect(() => {
    if (!connected) return;
    let cancelled = false;
    touched.current = false;
    client
      .getParameter(node, 'distance')
      .then((value) => {
        if (!cancelled && !touched.current && typeof value === 'number') setDistance(Math.round(value * 100));
      })
      .catch((e: unknown) => {
        if (!cancelled) onError(errorMessage(e));
      });
    return () => {
      cancelled = true;
    };
  }, [client, connected, node, onError]);

  const range = message === null ? '—' : message.range === null ? '範囲外' : `${message.range.toFixed(3)} m`;

  return (
    <section className="device" aria-label={`超音波距離センサー ${name}`}>
      <div className="device-header">
        <h3>
          超音波距離センサー <code>{node}</code>
        </h3>
        <button
          type="button"
          className="remove"
          disabled={!connected}
          aria-label={`超音波距離センサー ${name} を削除`}
          onClick={onRemove}
        >
          削除
        </button>
      </div>
      <label className="slider-row">
        <input
          type="range"
          min={0}
          max={MAX_DISTANCE_CM}
          step={1}
          value={distance}
          disabled={!connected || mount !== ''}
          aria-label={`超音波距離センサー ${name} の距離`}
          onChange={(e) => {
            const value = Number(e.target.value);
            touched.current = true;
            setDistance(value);
            sender.push(value);
          }}
        />
        <span className="value">{distance} cm</span>
      </label>
      <MountEditor device={`超音波距離センサー ${name}`} mount={mount} onMount={setMount} bases={bases} worldRunning={worldRunning} connected={connected} />
      {mount !== '' && (
        <MountAngle client={client} node={node} device={`超音波距離センサー ${name}`} connected={connected} onError={onError} />
      )}
      <SensorImperfections client={client} node={node} device={`超音波距離センサー ${name}`} connected={connected} onError={onError} />
      <p className="reading">
        受信値（range）: <strong data-testid={`ultrasonic-range-${name}`}>{range}</strong>
      </p>
      {message && (
        <p className="reading range-how" data-testid={`ultrasonic-how-${name}`}>
          {RADIATION[message.radiation_type] ?? `radiation_type ${message.radiation_type}`}・測れる範囲{' '}
          {message.min_range.toFixed(2)}〜{message.max_range.toFixed(2)} m・広がり {degrees(message.field_of_view)}・座標系{' '}
          <code>{message.header.frame_id}</code>
        </p>
      )}
      {message?.range === null && (
        <p className="device-note">
          測れる範囲の外は、ROS では ±inf（近すぎると -inf、遠すぎると +inf）。JSON には inf がないので、rosbridge は null で送る。
        </p>
      )}
      <RemapEditor device={`超音波距離センサー ${name}`} role="出力トピック" topic={topic} connected={connected} onApply={remap} />
    </section>
  );
}
