import { useEffect, useRef, useState } from 'react';
import { deviceNode, diffDriveTopic } from '../ros/devices';
import { driverName, otherSenders } from '../ros/drivers';
import { MessageTypes, type JointStateMessage, type OdometryMessage, type TwistMessage } from '../ros/graph';
import type { Senders } from '../ros/rosGraph';
import { fixed, orNaN } from '../ros/numbers';
import type { RosClient } from '../ros/types';
import { TopicStreamer } from '../workbench/TopicStreamer';
import { errorMessage } from './errors';
import { AccelerationLimit } from './ImperfectionSliders';
import { RemapEditor } from './RemapEditor';
import { useDeviceTopic } from './useDeviceTopic';
import { useNumberParameter } from './useNumberParameter';

export interface DiffDriveCardProps {
  client: RosClient;
  name: string;
  connected: boolean;
  /** The nodes that send on each topic. One besides this window that sends to the base's input drives the base. */
  senders: Senders;
  onError: (message: string) => void;
  onRemove: () => void;
}

/** kairos_nodes/diff_drive.py holds commands to these. */
const MAX_LINEAR = 0.5;
const MAX_ANGULAR = 2;
/** It stops after 0.5 s without a command, so a held command is sent again this often. */
const RESEND_MS = 100;
/** The newest points of each trail the drawing keeps. */
const TRAIL = 300;
/** The drawing shows at least this many metres either way of the start. */
const MIN_EXTENT = 1;

interface Pose {
  x: number;
  y: number;
  yaw: number;
}

const poseOf = (odometry: OdometryMessage): Pose => {
  const { position, orientation } = odometry.pose.pose;
  return { x: orNaN(position.x), y: orNaN(position.y), yaw: 2 * Math.atan2(orNaN(orientation.z), orNaN(orientation.w)) };
};
const degrees = (radians: number) => (radians * 180) / Math.PI;
const describe = (pose: Pose) =>
  `x ${fixed(pose.x, 3, ' m')}・y ${fixed(pose.y, 3, ' m')}・向き ${fixed(degrees(pose.yaw), 1, '°')}`;
const twistOf = (linear: number, angular: number): TwistMessage => ({
  linear: { x: linear, y: 0, z: 0 },
  angular: { x: 0, y: 0, z: angular },
});
/** The difference of two angles, from -π to π. */
const angleBetween = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
/** Whether all of a pose is a number, so that it can be drawn. */
const isPlace = ({ x, y, yaw }: Pose) => [x, y, yaw].every(Number.isFinite);
/** The trail with the newest pose at its end, if that is a place. */
const extended = (trail: Pose[], pose: Pose) => (isPlace(pose) ? [...trail.slice(1 - TRAIL), pose] : trail);
const path = (trail: Pose[]) => trail.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(3)} ${(-p.y).toFixed(3)}`).join(' ');

/**
 * One virtual differential drive base (/diff_drives/<name>). The sliders drive it with a
 * geometry_msgs/Twist, sent again while held as a teleop does; the card shows where its
 * odometry (nav_msgs/Odometry, from the wheels) says it is next to where it really is, and draws
 * both trails, which part when a wheel slips.
 */
export function DiffDriveCard({ client, name, connected, senders, onError, onRemove }: DiffDriveCardProps) {
  const node = deviceNode('diff_drive', name);
  const device = `差動二輪 ${name}`;
  const [topic, remap] = useDeviceTopic(client, node, diffDriveTopic(name, 'cmd_vel'), connected, onError);
  const [slip, setSlip] = useNumberParameter(client, node, 'slip', 0, connected, onError);
  const [command, setCommand] = useState({ linear: 0, angular: 0 });
  // Two senders on one input would take turns, so the sliders give way to a node.
  const drivers = otherSenders(senders, topic);
  const driven = drivers.length > 0;
  if (driven && (command.linear !== 0 || command.angular !== 0)) setCommand({ linear: 0, angular: 0 });
  const canDrive = connected && !driven;
  const streamer = useRef<TopicStreamer | null>(null);
  const [odometry, setOdometry] = useState<OdometryMessage | null>(null);
  const [truth, setTruth] = useState<Pose | null>(null);
  const [wheels, setWheels] = useState<JointStateMessage | null>(null);
  const [trails, setTrails] = useState<{ odom: Pose[]; truth: Pose[] }>({ odom: [], truth: [] });
  const odomTopic = diffDriveTopic(name, 'odom');
  const truthTopic = diffDriveTopic(name, 'ground_truth');
  const wheelTopic = diffDriveTopic(name, 'joint_states');

  // Send on whatever topic the base listens to now. The graph shows this window as a sender only
  // while it drives the base, or a trial would take it for a second one.
  useEffect(() => {
    const opened = new TopicStreamer(client);
    streamer.current = opened;
    return () => opened.dispose();
  }, [client, topic]);

  // A held command is sent again and again; a stop is sent once.
  useEffect(() => {
    if (!canDrive || (command.linear === 0 && command.angular === 0)) return;
    const timer = setInterval(
      () => streamer.current?.sendOnce(topic, MessageTypes.twist, twistOf(command.linear, command.angular)),
      RESEND_MS,
    );
    return () => clearInterval(timer);
  }, [command, canDrive, topic]);

  useEffect(
    () =>
      client.subscribe<OdometryMessage>(odomTopic, MessageTypes.odometry, (received) => {
        setOdometry(received);
        setTrails((t) => ({ ...t, odom: extended(t.odom, poseOf(received)) }));
      }),
    [client, odomTopic],
  );
  useEffect(
    () =>
      client.subscribe<OdometryMessage>(truthTopic, MessageTypes.odometry, (received) => {
        const pose = poseOf(received);
        setTruth(pose);
        setTrails((t) => ({ ...t, truth: extended(t.truth, pose) }));
      }),
    [client, truthTopic],
  );
  useEffect(
    () => client.subscribe<JointStateMessage>(wheelTopic, MessageTypes.jointState, setWheels),
    [client, wheelTopic],
  );

  const drive = (linear: number, angular: number) => {
    setCommand({ linear, angular });
    streamer.current?.sendOnce(topic, MessageTypes.twist, twistOf(linear, angular));
  };

  const reset = async () => {
    try {
      await client.callService(`${node}/reset`, 'std_srvs/srv/Trigger', {});
      setTrails({ odom: [], truth: [] });
    } catch (e) {
      onError(errorMessage(e));
    }
  };

  const estimate = odometry ? poseOf(odometry) : null;
  const all = [...trails.odom, ...trails.truth];
  const extent = Math.max(MIN_EXTENT, ...all.map((p) => Math.max(Math.abs(p.x), Math.abs(p.y)))) * 1.1;
  const mark = (estimate && isPlace(estimate) ? estimate : trails.odom.at(-1)) ?? { x: 0, y: 0, yaw: 0 };
  const size = extent / 12;

  return (
    <section className="device" aria-label={device}>
      <div className="device-header">
        <h3>
          差動二輪 <code>{node}</code>
        </h3>
        <button type="button" className="remove" disabled={!connected} aria-label={`${device} を削除`} onClick={onRemove}>
          削除
        </button>
      </div>
      <svg
        className="diff-map"
        viewBox={`${-extent} ${-extent} ${2 * extent} ${2 * extent}`}
        role="img"
        aria-label={`${device} の走った跡`}
      >
        <line className="diff-axis" x1={-extent} y1={0} x2={extent} y2={0} />
        <line className="diff-axis" x1={0} y1={-extent} x2={0} y2={extent} />
        <path className="diff-truth" d={path(trails.truth)} style={{ strokeWidth: extent / 100 }} />
        <path className="diff-odom" d={path(trails.odom)} style={{ strokeWidth: extent / 80 }} />
        {/* The base as its odometry has it: a triangle pointing along +x of the base. */}
        <polygon
          className="diff-base"
          points={`${size},0 ${-size * 0.6},${size * 0.6} ${-size * 0.6},${-size * 0.6}`}
          transform={`translate(${mark.x} ${-mark.y}) rotate(${-degrees(mark.yaw)})`}
        />
      </svg>
      <p className="diff-legend">
        <span>
          <span className="diff-key diff-odom" /> オドメトリ（odom）
        </span>
        <span>
          <span className="diff-key diff-truth" /> 実際（ground_truth）
        </span>
      </p>
      {driven && (
        <p className="device-note">
          {drivers.map(driverName).join('・')}がこの入力トピックへ送っています。手で動かすには、送っているノードを止めるか、入力トピックを付け替えます。
        </p>
      )}
      <label className="slider-row">
        <span className="slider-label nowrap">前進（m/s）</span>
        <input
          type="range"
          min={-MAX_LINEAR}
          max={MAX_LINEAR}
          step={0.05}
          value={command.linear}
          disabled={!canDrive}
          aria-label={`${device} の前進の速さ`}
          onChange={(e) => drive(Number(e.target.value), command.angular)}
        />
        <span className="value">{command.linear.toFixed(2)}</span>
      </label>
      <label className="slider-row">
        <span className="slider-label nowrap">曲がる（rad/s・左が +）</span>
        <input
          type="range"
          min={-MAX_ANGULAR}
          max={MAX_ANGULAR}
          step={0.1}
          value={command.angular}
          disabled={!canDrive}
          aria-label={`${device} の曲がる速さ`}
          onChange={(e) => drive(command.linear, Number(e.target.value))}
        />
        <span className="value">{command.angular.toFixed(1)}</span>
      </label>
      <div className="actuator-buttons">
        <button type="button" disabled={!canDrive} aria-label={`${device} を止める`} onClick={() => drive(0, 0)}>
          停止
        </button>
        <button type="button" disabled={!connected} aria-label={`${device} の位置を戻す`} onClick={() => void reset()}>
          位置を戻す
        </button>
      </div>
      <label className="slider-row">
        <span className="slider-label nowrap">右車輪の滑り（%）</span>
        <input
          type="range"
          min={0}
          max={30}
          step={1}
          value={Math.round(slip * 100)}
          disabled={!connected}
          aria-label={`${device} の右車輪の滑り`}
          onChange={(e) => setSlip(Number(e.target.value) / 100)}
        />
        <span className="value">{Math.round(slip * 100)}</span>
      </label>
      <AccelerationLimit client={client} node={node} device={device} connected={connected} onError={onError} />
      <p className="reading">
        オドメトリ: <strong data-testid={`diff-odom-${name}`}>{estimate ? describe(estimate) : '—'}</strong>
      </p>
      <p className="reading">
        実際: <strong data-testid={`diff-truth-${name}`}>{truth ? describe(truth) : '—'}</strong>
      </p>
      {estimate && truth && (
        <p className="reading range-how" data-testid={`diff-error-${name}`}>
          オドメトリの誤差: ずれ {fixed(Math.hypot(estimate.x - truth.x, estimate.y - truth.y), 3, ' m')}・向き{' '}
          {fixed(Math.abs(degrees(angleBetween(estimate.yaw, truth.yaw))), 1, '°')}
        </p>
      )}
      <p className="reading range-how" data-testid={`diff-twist-${name}`}>
        {odometry
          ? `前進 ${fixed(odometry.twist.twist.linear.x, 2, ' m/s')}・曲がる ${fixed(odometry.twist.twist.angular.z, 2, ' rad/s')}`
          : '—'}
      </p>
      <p className="reading range-how" data-testid={`diff-wheels-${name}`}>
        車輪{' '}
        {wheels && wheels.velocity.length === 2
          ? `左 ${fixed(wheels.velocity[0], 2, ' rad/s')}・右 ${fixed(wheels.velocity[1], 2, ' rad/s')}`
          : '—'}
      </p>
      <p className="reading range-how" data-testid={`diff-frames-${name}`}>
        座標系 {name}_odom → {name}_base_link・トピック <code>{odomTopic}</code>
      </p>
      <p className="device-note">
        左右の車輪の速さの差で曲がる（間隔 0.3 m、半径 0.05 m）。オドメトリは車輪の回転から位置を推定するので、車輪が滑ると実際の位置からずれていく。指令が
        0.5 秒届かないと止まるので、動かしている間は 0.1 秒ごとに送り直す。
      </p>
      <RemapEditor device={device} role="入力トピック" topic={topic} connected={connected} onApply={remap} />
    </section>
  );
}
