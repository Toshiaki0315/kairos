import { useEffect, useState } from 'react';
import { deviceNode, lidarTopic } from '../ros/devices';
import { MessageTypes, type LaserScanMessage } from '../ros/graph';
import { fixed, orNaN } from '../ros/numbers';
import type { RosClient } from '../ros/types';
import { SensorImperfections } from './ImperfectionSliders';
import { MountEditor, useMount } from './MountEditor';
import { RemapEditor } from './RemapEditor';
import { useDeviceTopic } from './useDeviceTopic';
import { useNumberParameter } from './useNumberParameter';

export interface LidarCardProps {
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

const NO_BASES: readonly string[] = [];

/** Half the drawing's width, in its own units; range_max reaches the edge. */
const RADIUS = 100;

/**
 * Where each beam ended, in the drawing: forward (+x) is up and left (+y) is left. There are no
 * points when what it takes to place them is no number.
 */
function scanPoints(scan: LaserScanMessage): { x: number; y: number }[] {
  const [scale, first, step] = [RADIUS / orNaN(scan.range_max), orNaN(scan.angle_min), orNaN(scan.angle_increment)];
  if (![scale, first, step].every(Number.isFinite)) return [];
  return scan.ranges.flatMap((range, i) => {
    if (range === null) return [];
    const angle = first + i * step;
    return [{ x: -range * Math.sin(angle) * scale, y: -range * Math.cos(angle) * scale }];
  });
}

/** The range of the beam nearest straight ahead (0 rad), or undefined when no beam points there. */
function frontRange(scan: LaserScanMessage): number | null | undefined {
  const index = Math.round((0 - orNaN(scan.angle_min)) / orNaN(scan.angle_increment));
  return scan.ranges[index];
}

/**
 * One virtual 2D LiDAR (/lidars/<name>) in its 6 m x 4 m room. The sliders place the pillar it
 * sees; the card draws the sensor_msgs/LaserScan it sends, one point per beam, and says how the
 * scan was taken.
 */
export function LidarCard({ client, name, connected, bases = NO_BASES, worldRunning = false, onError, onRemove }: LidarCardProps) {
  const node = deviceNode('lidar', name);
  const device = `LiDAR ${name}`;
  const [topic, remap] = useDeviceTopic(client, node, lidarTopic(name), connected, onError);
  const [mount, setMount] = useMount(client, node, connected, onError);
  const [angle, setAngle] = useNumberParameter(client, node, 'obstacle_angle', 0, connected, onError);
  const [distance, setDistance] = useNumberParameter(client, node, 'obstacle_distance', 1, connected, onError);
  // A scan belongs to the topic it came from, so remapping shows "—" until the new topic speaks.
  const [reading, setReading] = useState<{ topic: string; scan: LaserScanMessage } | null>(null);
  const scan = reading?.topic === topic ? reading.scan : null;

  useEffect(
    () =>
      client.subscribe<LaserScanMessage>(topic, MessageTypes.laserScan, (received) =>
        setReading({ topic, scan: received }),
      ),
    [client, topic],
  );

  const points = scan ? scanPoints(scan) : [];
  const front = scan ? frontRange(scan) : undefined;
  const outOfRange = scan ? scan.ranges.filter((range) => range === null).length : 0;

  return (
    <section className="device" aria-label={device}>
      <div className="device-header">
        <h3>
          LiDAR <code>{node}</code>
        </h3>
        <button type="button" className="remove" disabled={!connected} aria-label={`${device} を削除`} onClick={onRemove}>
          削除
        </button>
      </div>
      <label className="slider-row">
        <span className="slider-label obstacle-label">障害物の向き</span>
        <input
          type="range"
          min={-180}
          max={180}
          step={1}
          value={angle}
          disabled={!connected || mount !== ''}
          aria-label={`${device} の障害物の向き`}
          onChange={(e) => setAngle(Number(e.target.value))}
        />
        <span className="value">{angle.toFixed(0)}°</span>
      </label>
      <label className="slider-row">
        <span className="slider-label obstacle-label">障害物までの距離</span>
        <input
          type="range"
          min={0.5}
          max={1.5}
          step={0.05}
          value={distance}
          disabled={!connected || mount !== ''}
          aria-label={`${device} の障害物までの距離`}
          onChange={(e) => setDistance(Number(e.target.value))}
        />
        <span className="value">{distance.toFixed(2)} m</span>
      </label>
      <MountEditor device={device} mount={mount} onMount={setMount} bases={bases} worldRunning={worldRunning} connected={connected} />
      <SensorImperfections client={client} node={node} device={device} connected={connected} onError={onError} />
      <svg
        className="scan"
        viewBox={`${-RADIUS - 6} ${-RADIUS - 6} ${2 * RADIUS + 12} ${2 * RADIUS + 12}`}
        role="img"
        aria-label={`${device} が測った点`}
      >
        <circle className="scan-reach" cx={0} cy={0} r={RADIUS} />
        {points.map((p, i) => (
          <circle key={i} className="scan-point" cx={p.x} cy={p.y} r={1.6} />
        ))}
        {/* The LiDAR, pointing forward (+x, up). */}
        <polygon className="scan-origin" points="0,-7 5,5 -5,5" />
      </svg>
      <p className="reading">
        正面（0°）:{' '}
        <strong data-testid={`lidar-front-${name}`}>
          {front === undefined ? '—' : front === null ? '範囲外' : `${front.toFixed(3)} m`}
        </strong>
      </p>
      <p className="reading range-how" data-testid={`lidar-summary-${name}`}>
        {scan === null
          ? '—'
          : `${scan.ranges.length} 本・角度の刻み ${fixed((orNaN(scan.angle_increment) * 180) / Math.PI, 2, '°')}（${fixed(scan.angle_increment, 4, ' rad')}）・測れる距離 ${fixed(scan.range_min, 2)}〜${fixed(scan.range_max, 2, ' m')}・範囲外 ${outOfRange} 本（null）・座標系 ${scan.header.frame_id}`}
      </p>
      <p className="device-note">
        {mount === ''
          ? 'LiDAR は 6 m × 4 m の部屋の真ん中で、上（+x）を向いている。'
          : '図の上は、車体の正面の向き。'}
        1 通の ranges に、angle_min から angle_increment
        ずつ回した向きの距離が並ぶ。図は、その向きと距離から点を打ったもの。外の円は range_max。部屋の四隅は range_max
        より遠いので inf になり、rosbridge では null で届く。
      </p>
      <RemapEditor device={device} role="出力トピック" topic={topic} connected={connected} onApply={remap} />
    </section>
  );
}
