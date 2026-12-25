import { useEffect, useRef, useState } from 'react';
import { bldcMotorStateTopic, bldcMotorTopic, deviceNode } from '../ros/devices';
import { MessageTypes, type Float32Message, type JointStateMessage } from '../ros/graph';
import { fixed, orNaN } from '../ros/numbers';
import type { RosClient, RosPublisher } from '../ros/types';
import { RemapEditor } from './RemapEditor';
import { useDeviceTopic } from './useDeviceTopic';
import { useNumberParameter } from './useNumberParameter';

export interface BldcMotorCardProps {
  client: RosClient;
  name: string;
  connected: boolean;
  onError: (message: string) => void;
  onRemove: () => void;
}

/** kairos_nodes/bldc_motor.py holds commands to ±100 rad/s. */
const MAX_VELOCITY = 100;
/** Closer than this, the state counts as having reached the command. */
const REACHED = 0.005;

const rpm = (radiansPerSecond: number) => (radiansPerSecond * 60) / (2 * Math.PI);
const speed = (radiansPerSecond: number) =>
  `${fixed(radiansPerSecond, 2, ' rad/s')}（${fixed(rpm(radiansPerSecond), 0, ' rpm')}）`;
/** Where a velocity sits on the meter, from 0 % (full reverse) to 100 % (full forward). */
const onMeter = (radiansPerSecond: number) =>
  `${((Math.max(-MAX_VELOCITY, Math.min(MAX_VELOCITY, radiansPerSecond)) + MAX_VELOCITY) / (2 * MAX_VELOCITY)) * 100}%`;

/**
 * One virtual brushless motor (/bldc_motors/<name>). The slider commands a velocity
 * (std_msgs/Float64); the card shows that command as it arrives on the topic next to the
 * velocity the motor measures (sensor_msgs/JointState), which follows no faster than the
 * acceleration limit: command and state are separate, as in ros2_control.
 */
export function BldcMotorCard({ client, name, connected, onError, onRemove }: BldcMotorCardProps) {
  const node = deviceNode('bldc_motor', name);
  const device = `BLDC モーター ${name}`;
  const [topic, remap] = useDeviceTopic(client, node, bldcMotorTopic(name), connected, onError);
  const [acceleration, setAcceleration] = useNumberParameter(client, node, 'max_acceleration', 20, connected, onError);
  const [slider, setSlider] = useState(0);
  const publisher = useRef<RosPublisher | null>(null);
  // A command belongs to the topic it came from, so remapping shows "—" until the new topic speaks.
  const [heard, setHeard] = useState<{ topic: string; velocity: number } | null>(null);
  const command = heard?.topic === topic ? heard.velocity : null;
  const [state, setState] = useState<JointStateMessage | null>(null);
  const stateTopic = bldcMotorStateTopic(name);

  // Send on whatever topic the motor listens to now.
  useEffect(() => {
    const opened = client.createPublisher(topic, MessageTypes.float64);
    publisher.current = opened;
    return () => {
      opened.close();
      if (publisher.current === opened) publisher.current = null;
    };
  }, [client, topic]);

  // The command as the motor hears it, whoever sent it.
  useEffect(
    () =>
      client.subscribe<Float32Message>(topic, MessageTypes.float64, (message) =>
        setHeard({ topic, velocity: orNaN(message.data) }),
      ),
    [client, topic],
  );

  useEffect(
    () => client.subscribe<JointStateMessage>(stateTopic, MessageTypes.jointState, setState),
    [client, stateTopic],
  );

  const send = (velocity: number) => {
    setSlider(velocity);
    publisher.current?.publish({ data: velocity });
  };

  const velocity = state ? orNaN(state.velocity[0]) : undefined;
  const position = state ? orNaN(state.position[0]) : undefined;
  const gap = command !== null && velocity !== undefined ? command - velocity : NaN;

  return (
    <section className="device" aria-label={device}>
      <div className="device-header">
        <h3>
          BLDC モーター <code>{node}</code>
        </h3>
        <button type="button" className="remove" disabled={!connected} aria-label={`${device} を削除`} onClick={onRemove}>
          削除
        </button>
      </div>
      <label className="slider-row">
        <span className="slider-label nowrap">指令（rad/s）</span>
        <input
          type="range"
          min={-MAX_VELOCITY}
          max={MAX_VELOCITY}
          step={1}
          value={slider}
          disabled={!connected}
          aria-label={`${device} の指令`}
          onChange={(e) => send(Number(e.target.value))}
        />
        <span className="value">{slider.toFixed(0)}</span>
        <button type="button" className="nowrap" disabled={!connected} aria-label={`${device} を止める`} onClick={() => send(0)}>
          停止
        </button>
      </label>
      <label className="slider-row">
        <span className="slider-label nowrap">加速の上限（rad/s²）</span>
        <input
          type="range"
          min={5}
          max={500}
          step={5}
          value={acceleration}
          disabled={!connected}
          aria-label={`${device} の加速の上限`}
          onChange={(e) => setAcceleration(Number(e.target.value))}
        />
        <span className="value">{acceleration.toFixed(0)}</span>
      </label>
      <div className="bldc-meter" role="img" aria-label={`${device} の指令と実際の速さ`}>
        <span className="bldc-zero" />
        {Number.isFinite(command) && <span className="bldc-mark bldc-command" style={{ left: onMeter(command!) }} />}
        {Number.isFinite(velocity) && <span className="bldc-mark bldc-velocity" style={{ left: onMeter(velocity!) }} />}
      </div>
      <p className="reading">
        <span className="bldc-key bldc-command" /> 指令（command）:{' '}
        <strong data-testid={`bldc-command-${name}`}>{command === null ? '—' : speed(command)}</strong>
      </p>
      <p className="reading">
        <span className="bldc-key bldc-velocity" /> 実際（state）:{' '}
        <strong data-testid={`bldc-velocity-${name}`}>{velocity === undefined ? '—' : speed(velocity)}</strong>
      </p>
      {Number.isFinite(gap) && (
        <p className="reading range-how" data-testid={`bldc-gap-${name}`}>
          {Math.abs(gap) < REACHED ? '指令どおり' : `指令まであと ${Math.abs(gap).toFixed(2)} rad/s`}
        </p>
      )}
      <p className="reading range-how" data-testid={`bldc-position-${name}`}>
        回った角度{' '}
        {position === undefined
          ? '—'
          : `${fixed(position, 2, ' rad')}（${fixed(position / (2 * Math.PI), 2, ' 回転')}）・関節 ${state?.name[0] ?? '—'}`}
      </p>
      <p className="reading range-how">
        状態トピック <code>{stateTopic}</code>
      </p>
      <p className="device-note">
        指令と状態は別のトピック。モーターは加速の上限より速くは速さを変えられないので、指令を変えてもしばらくは一致しない（ros2_control
        の command と state の考え方）。指令は ±100 rad/s に収める。
      </p>
      <RemapEditor device={device} role="入力トピック" topic={topic} connected={connected} onApply={remap} />
    </section>
  );
}
