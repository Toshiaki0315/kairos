import type { RosClient } from '../ros/types';
import { useNumberParameter } from './useNumberParameter';
import { useStringParameter } from './useStringParameter';

const isString = (value: unknown): value is string => typeof value === 'string';

/** The diff drive a sensor is on ('' for none), read from its node, and a way to move it to another. */
export function useMount(client: RosClient, node: string, connected: boolean, onError: (message: string) => void) {
  return useStringParameter(client, node, 'mount', '', isString, connected, onError);
}

export interface MountEditorProps {
  /** What the card calls the sensor, e.g. LiDAR top. */
  device: string;
  /** The diff drive it is on, or '' for none. */
  mount: string;
  onMount: (base: string) => Promise<void>;
  /** The diff drives there are. */
  bases: readonly string[];
  worldRunning: boolean;
  connected: boolean;
}

/** Puts a sensor on a diff drive, so that it measures the room from where the base really is. */
export function MountEditor({ device, mount, onMount, bases, worldRunning, connected }: MountEditorProps) {
  const missing = mount !== '' && !bases.includes(mount);
  return (
    <>
      <label className="slider-row mount-row">
        <span className="slider-label">載せる先</span>
        <select
          value={mount}
          disabled={!connected}
          aria-label={`${device} を載せる先`}
          title="差動二輪に載せると、その位置から走行環境の壁と柱を測る（mount）"
          onChange={(e) => void onMount(e.target.value)}
        >
          <option value="">なし</option>
          {bases.map((base) => (
            <option key={base} value={base}>
              {base}
            </option>
          ))}
          {missing && <option value={mount}>{mount}（ありません）</option>}
        </select>
      </label>
      {mount !== '' && (
        <p className="device-note">
          {missing
            ? `差動二輪 ${mount} がないので、何も送らない。安全制御は、値が途切れたとみなして止まる。`
            : worldRunning
              ? `差動二輪 ${mount} の位置から、走行環境の壁と柱までを測っている。障害物のスライダーは使わない。`
              : '走行環境がないので、何も映らない（範囲外になる）。ワークベンチの「走行環境」タブで始められる。'}
        </p>
      )}
    </>
  );
}

export interface MountAngleProps {
  client: RosClient;
  node: string;
  device: string;
  connected: boolean;
  onError: (message: string) => void;
}

/** Which way a sensor on a base looks, from straight ahead. */
export function MountAngle({ client, node, device, connected, onError }: MountAngleProps) {
  const [angle, setAngle] = useNumberParameter(client, node, 'mount_angle', 0, connected, onError);
  return (
    <label className="slider-row mount-row">
      <span className="slider-label">取り付ける向き</span>
      <input
        type="range"
        min={-180}
        max={180}
        step={5}
        value={angle}
        disabled={!connected}
        aria-label={`${device} の取り付ける向き`}
        title="車体の正面からの角度。左が +（mount_angle）"
        onChange={(e) => setAngle(Number(e.target.value))}
      />
      <span className="value">{angle.toFixed(0)}°</span>
    </label>
  );
}
