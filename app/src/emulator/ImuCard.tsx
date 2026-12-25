import { useEffect, useState } from 'react';
import { deviceNode, imuTopic } from '../ros/devices';
import { MessageTypes, type ImuMessage, type RosFloat } from '../ros/graph';
import { rpyFromQuaternion } from '../ros/quaternion';
import { fixed, orNaN } from '../ros/numbers';
import type { RosClient } from '../ros/types';
import { RemapEditor } from './RemapEditor';
import { useDeviceTopic } from './useDeviceTopic';
import { useNumberParameter } from './useNumberParameter';

export interface ImuCardProps {
  client: RosClient;
  name: string;
  connected: boolean;
  onError: (message: string) => void;
  onRemove: () => void;
}

/** The attitude parameters, in degrees, as kairos_nodes/imu.py declares them. */
const ANGLES = [
  { parameter: 'roll', label: 'ロール', min: -180, max: 180 },
  { parameter: 'pitch', label: 'ピッチ', min: -90, max: 90 },
  { parameter: 'yaw', label: 'ヨー', min: -180, max: 180 },
] as const;

interface AngleSliderProps {
  client: RosClient;
  node: string;
  device: string;
  angle: (typeof ANGLES)[number];
  connected: boolean;
  onError: (message: string) => void;
}

function AngleSlider({ client, node, device, angle, connected, onError }: AngleSliderProps) {
  const [value, setValue] = useNumberParameter(client, node, angle.parameter, 0, connected, onError);
  return (
    <label className="slider-row">
      <span className="slider-label angle-label">{angle.label}</span>
      <input
        type="range"
        min={angle.min}
        max={angle.max}
        step={1}
        value={value}
        disabled={!connected}
        aria-label={`${device} の${angle.label}`}
        onChange={(e) => setValue(Number(e.target.value))}
      />
      <span className="value">{value.toFixed(0)}°</span>
    </label>
  );
}

const xyz = (v: { x: RosFloat; y: RosFloat; z: RosFloat }, digits: number) =>
  `x ${fixed(v.x, digits)}・y ${fixed(v.y, digits)}・z ${fixed(v.z, digits)}`;

/**
 * One virtual IMU (/imus/<name>). The sliders set the attitude it turns to; the card shows the
 * sensor_msgs/Imu it sends: the orientation as a quaternion (and the angles the app reads from
 * it), the turn rate, the acceleration it feels, and how sure it is of each.
 */
export function ImuCard({ client, name, connected, onError, onRemove }: ImuCardProps) {
  const node = deviceNode('imu', name);
  const device = `IMU ${name}`;
  const [topic, remap] = useDeviceTopic(client, node, imuTopic(name), connected, onError);
  // A message belongs to the topic it came from, so remapping shows "—" until the new topic speaks.
  const [reading, setReading] = useState<{ topic: string; message: ImuMessage } | null>(null);
  const message = reading?.topic === topic ? reading.message : null;

  useEffect(
    () => client.subscribe<ImuMessage>(topic, MessageTypes.imu, (received) => setReading({ topic, message: received })),
    [client, topic],
  );

  const q = message?.orientation;
  const attitude = q ? rpyFromQuaternion({ x: orNaN(q.x), y: orNaN(q.y), z: orNaN(q.z), w: orNaN(q.w) }) : null;

  return (
    <section className="device" aria-label={device}>
      <div className="device-header">
        <h3>
          IMU <code>{node}</code>
        </h3>
        <button type="button" className="remove" disabled={!connected} aria-label={`${device} を削除`} onClick={onRemove}>
          削除
        </button>
      </div>
      {ANGLES.map((angle) => (
        <AngleSlider
          key={angle.parameter}
          client={client}
          node={node}
          device={device}
          angle={angle}
          connected={connected}
          onError={onError}
        />
      ))}
      <p className="reading">
        受信した傾き:{' '}
        <strong data-testid={`imu-attitude-${name}`}>
          {attitude === null
            ? '—'
            : `ロール ${fixed(attitude.roll, 1, '°')}・ピッチ ${fixed(attitude.pitch, 1, '°')}・ヨー ${fixed(attitude.yaw, 1, '°')}`}
        </strong>
      </p>
      {message && q && (
        <>
          <p className="reading range-how" data-testid={`imu-orientation-${name}`}>
            向き（クォータニオン） {xyz(q, 4)}・w {fixed(q.w, 4)}
          </p>
          <p className="reading range-how" data-testid={`imu-angular-${name}`}>
            角速度 {xyz(message.angular_velocity, 2)} rad/s
          </p>
          <p className="reading range-how" data-testid={`imu-acceleration-${name}`}>
            加速度 {xyz(message.linear_acceleration, 2)} m/s²
          </p>
          <p className="reading range-how" data-testid={`imu-covariance-${name}`}>
            共分散（対角） 向き {fixed(message.orientation_covariance[0], 4)}・角速度{' '}
            {fixed(message.angular_velocity_covariance[0], 4)}・加速度{' '}
            {fixed(message.linear_acceleration_covariance[0], 4)}・座標系 <code>{message.header.frame_id}</code>
          </p>
        </>
      )}
      <p className="device-note">
        IMU は毎秒 90° で目標の傾きへ回り、回っている間だけ角速度が出る。止まっていると、加速度は重力だけ（水平なら z が 9.81
        m/s²）。ロール・ピッチ・ヨーは、送られたクォータニオンからアプリが計算したもの。
      </p>
      <RemapEditor device={device} role="出力トピック" topic={topic} connected={connected} onApply={remap} />
    </section>
  );
}
