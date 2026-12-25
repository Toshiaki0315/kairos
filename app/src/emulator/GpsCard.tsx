import { useEffect, useState, type FormEvent } from 'react';
import { deviceNode, gpsTopic } from '../ros/devices';
import { MessageTypes, type NavSatFixMessage } from '../ros/graph';
import { fixed, orNaN } from '../ros/numbers';
import type { RosClient } from '../ros/types';
import { RemapEditor } from './RemapEditor';
import { useDeviceTopic } from './useDeviceTopic';
import { useNumberParameter } from './useNumberParameter';
import { useStringParameter } from './useStringParameter';

export interface GpsCardProps {
  client: RosClient;
  name: string;
  connected: boolean;
  onError: (message: string) => void;
  onRemove: () => void;
}

/** The kinds of fix kairos_nodes/gps.py knows, and what the receiver is then sure of. */
const FIXES = [
  { value: 'no_fix', label: '測位できていない' },
  { value: 'fix', label: '単独測位（±3 m）' },
  { value: 'sbas', label: '衛星からの補強つき（±1 m）' },
  { value: 'gbas', label: '地上局からの補強つき（±2 cm）' },
] as const;
type Fix = (typeof FIXES)[number]['value'];
const isFix = (value: unknown): value is Fix => FIXES.some((f) => f.value === value);

const STATUS_LABELS: Record<number, string> = {
  [-2]: '分からない（UNKNOWN）',
  [-1]: '測位できていない（NO_FIX）',
  0: '単独測位（FIX）',
  1: '衛星からの補強つき（SBAS_FIX）',
  2: '地上局からの補強つき（GBAS_FIX）',
};
const SERVICES: [number, string][] = [
  [1, 'GPS'],
  [2, 'GLONASS'],
  [4, 'COMPASS'],
  [8, 'Galileo'],
];
const COVARIANCE_TYPES = ['UNKNOWN', 'APPROXIMATED', 'DIAGONAL_KNOWN', 'KNOWN'];

/** The position fields, as kairos_nodes/gps.py declares them. */
const FIELDS = [
  { parameter: 'latitude', label: '緯度', unit: '°', min: -90, max: 90, initial: 35.681236 },
  { parameter: 'longitude', label: '経度', unit: '°', min: -180, max: 180, initial: 139.767125 },
  { parameter: 'altitude', label: '高度', unit: 'm', min: -500, max: 9000, initial: 40 },
] as const;
type Field = (typeof FIELDS)[number]['parameter'];

function certainty(fix: NavSatFixMessage): string {
  const type = COVARIANCE_TYPES[fix.position_covariance_type] ?? String(fix.position_covariance_type);
  if (fix.position_covariance_type === 0) return `分からない（${type}）`;
  const across = Math.sqrt(orNaN(fix.position_covariance[0]));
  const up = Math.sqrt(orNaN(fix.position_covariance[8]));
  return `水平 ±${fixed(across, 2, ' m')}・垂直 ±${fixed(up, 2, ' m')}（${type}）`;
}

/**
 * One virtual GPS receiver (/gps/<name>). The fields set where it is and the menu what kind of
 * fix it has; the card shows the sensor_msgs/NavSatFix it sends: the status, the position and
 * how sure it is of it.
 */
export function GpsCard({ client, name, connected, onError, onRemove }: GpsCardProps) {
  const node = deviceNode('gps', name);
  const device = `GPS ${name}`;
  const [topic, remap] = useDeviceTopic(client, node, gpsTopic(name), connected, onError);
  const [fixKind, setFixKind] = useStringParameter<Fix>(client, node, 'fix', 'fix', isFix, connected, onError);
  const latitude = useNumberParameter(client, node, 'latitude', FIELDS[0].initial, connected, onError);
  const longitude = useNumberParameter(client, node, 'longitude', FIELDS[1].initial, connected, onError);
  const altitude = useNumberParameter(client, node, 'altitude', FIELDS[2].initial, connected, onError);
  const position: Record<Field, [number, (next: number) => void]> = { latitude, longitude, altitude };
  // What is typed but not set yet; a field with no draft shows the node's value.
  const [drafts, setDrafts] = useState<Partial<Record<Field, string>>>({});
  // A fix belongs to the topic it came from, so remapping shows "—" until the new topic speaks.
  const [reading, setReading] = useState<{ topic: string; fix: NavSatFixMessage } | null>(null);
  const fix = reading?.topic === topic ? reading.fix : null;

  useEffect(
    () =>
      client.subscribe<NavSatFixMessage>(topic, MessageTypes.navSatFix, (received) =>
        setReading({ topic, fix: received }),
      ),
    [client, topic],
  );

  const draftValue = (field: (typeof FIELDS)[number]) => {
    const draft = drafts[field.parameter];
    if (draft === undefined) return position[field.parameter][0];
    const value = Number(draft);
    return draft.trim() !== '' && value >= field.min && value <= field.max ? value : null;
  };
  const valid = FIELDS.every((field) => draftValue(field) !== null);

  const applyPosition = (e: FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    for (const field of FIELDS) {
      if (drafts[field.parameter] !== undefined) position[field.parameter][1](draftValue(field)!);
    }
    setDrafts({});
  };

  const services = fix ? SERVICES.filter(([bit]) => fix.status.service & bit).map(([, label]) => label) : [];

  return (
    <section className="device" aria-label={device}>
      <div className="device-header">
        <h3>
          GPS <code>{node}</code>
        </h3>
        <button type="button" className="remove" disabled={!connected} aria-label={`${device} を削除`} onClick={onRemove}>
          削除
        </button>
      </div>
      <form className="gps-position" onSubmit={applyPosition}>
        {FIELDS.map((field) => (
          <label key={field.parameter} className="gps-field">
            <span className="slider-label">{field.label}</span>
            <input
              type="number"
              step="any"
              min={field.min}
              max={field.max}
              value={drafts[field.parameter] ?? String(position[field.parameter][0])}
              disabled={!connected}
              aria-label={`${device} の${field.label}`}
              onChange={(e) => setDrafts((d) => ({ ...d, [field.parameter]: e.target.value }))}
            />
            <span className="slider-label">{field.unit}</span>
          </label>
        ))}
        <button type="submit" disabled={!connected || !valid}>
          位置を設定
        </button>
      </form>
      <label className="slider-row">
        <span className="slider-label">測位の状態</span>
        <select
          aria-label={`${device} の測位の状態`}
          value={fixKind}
          disabled={!connected}
          onChange={(e) => void setFixKind(e.target.value as Fix)}
        >
          {FIXES.map((f) => (
            <option key={f.value} value={f.value}>
              {f.label}
            </option>
          ))}
        </select>
      </label>
      <p className="reading">
        受信した状態:{' '}
        <strong data-testid={`gps-status-${name}`}>
          {fix === null
            ? '—'
            : `${STATUS_LABELS[fix.status.status] ?? `status ${fix.status.status}`}${services.length ? `・衛星 ${services.join('・')}` : ''}`}
        </strong>
      </p>
      {fix && (
        <>
          <p className="reading range-how" data-testid={`gps-position-${name}`}>
            {fix.latitude === null || fix.longitude === null
              ? '位置なし（NaN → null）'
              : `緯度 ${fix.latitude.toFixed(6)}°・経度 ${fix.longitude.toFixed(6)}°・高度 ${fixed(fix.altitude, 1, ' m')}`}
          </p>
          <p className="reading range-how" data-testid={`gps-certainty-${name}`}>
            位置の確かさ {certainty(fix)}・座標系 <code>{fix.header.frame_id}</code>
          </p>
        </>
      )}
      <p className="device-note">
        GPS は 1 秒に 1 回送る。緯度 0.00001° はおよそ 1 m。補強のある測位ほど position_covariance
        が小さくなる（± は標準偏差）。測位できていないと位置は NaN で、rosbridge では null で届く。
      </p>
      <RemapEditor device={device} role="出力トピック" topic={topic} connected={connected} onApply={remap} />
    </section>
  );
}
