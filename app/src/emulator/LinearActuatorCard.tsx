import { useEffect, useRef, useState } from 'react';
import { deviceNode, linearActuatorStateTopic, linearActuatorTopic } from '../ros/devices';
import { MessageTypes, type Float32Message, type JointStateMessage } from '../ros/graph';
import { fixed, orNaN } from '../ros/numbers';
import type { RosClient, RosPublisher } from '../ros/types';
import { RemapEditor } from './RemapEditor';
import { useDeviceTopic } from './useDeviceTopic';
import { useNumberParameter } from './useNumberParameter';

export interface LinearActuatorCardProps {
  client: RosClient;
  name: string;
  connected: boolean;
  onError: (message: string) => void;
  onRemove: () => void;
}

/** kairos_nodes/linear_actuator.py: the rod comes out up to 100 mm. */
const STROKE_MM = 100;
/** Closer than this, the rod counts as being where it was told. */
const REACHED_MM = 0.05;
/** The drawing: the body, and the rod at full stroke, in SVG units. */
const BODY = 120;
const ROD = 100;

const mm = (metres: number) => metres * 1000;
const length = (metres: number) => `${fixed(mm(metres), 1, ' mm')}（${fixed(metres, 4, ' m')}）`;

/**
 * One virtual linear actuator (/linear_actuators/<name>). The slider tells it where to put its
 * rod (std_msgs/Float64, metres); the card shows that command as it arrives next to where the
 * rod is (sensor_msgs/JointState of a prismatic joint), and the frames it sends on /tf.
 */
export function LinearActuatorCard({ client, name, connected, onError, onRemove }: LinearActuatorCardProps) {
  const node = deviceNode('linear_actuator', name);
  const device = `リニアアクチュエーター ${name}`;
  const [topic, remap] = useDeviceTopic(client, node, linearActuatorTopic(name), connected, onError);
  const [speed, setSpeed] = useNumberParameter(client, node, 'speed', 0.02, connected, onError);
  const [slider, setSlider] = useState(0);
  const publisher = useRef<RosPublisher | null>(null);
  // A command belongs to the topic it came from, so remapping shows "—" until the new topic speaks.
  const [heard, setHeard] = useState<{ topic: string; position: number } | null>(null);
  const command = heard?.topic === topic ? heard.position : null;
  const [state, setState] = useState<JointStateMessage | null>(null);
  const stateTopic = linearActuatorStateTopic(name);

  // Send on whatever topic the actuator listens to now.
  useEffect(() => {
    const opened = client.createPublisher(topic, MessageTypes.float64);
    publisher.current = opened;
    return () => {
      opened.close();
      if (publisher.current === opened) publisher.current = null;
    };
  }, [client, topic]);

  // The command as the actuator hears it, whoever sent it.
  useEffect(
    () =>
      client.subscribe<Float32Message>(topic, MessageTypes.float64, (message) =>
        setHeard({ topic, position: orNaN(message.data) }),
      ),
    [client, topic],
  );

  useEffect(
    () => client.subscribe<JointStateMessage>(stateTopic, MessageTypes.jointState, setState),
    [client, stateTopic],
  );

  const send = (millimetres: number) => {
    setSlider(millimetres);
    publisher.current?.publish({ data: millimetres / 1000 });
  };

  const position = state ? orNaN(state.position[0]) : undefined;
  const velocity = state ? orNaN(state.velocity[0]) : undefined;
  const gap = command !== null && position !== undefined ? mm(command) - mm(position) : NaN;
  const out = position === undefined || Number.isNaN(position) ? 0 : Math.max(0, Math.min(1, mm(position) / STROKE_MM));

  return (
    <section className="device" aria-label={device}>
      <div className="device-header">
        <h3>
          リニアアクチュエーター <code>{node}</code>
        </h3>
        <button type="button" className="remove" disabled={!connected} aria-label={`${device} を削除`} onClick={onRemove}>
          削除
        </button>
      </div>
      <svg
        className="actuator"
        viewBox={`0 0 ${BODY + ROD + 12} 28`}
        role="img"
        aria-label={`${device} のロッド`}
      >
        <rect className="actuator-rod" x={BODY - 4} y={10} width={4 + out * ROD} height={8} rx={2} />
        <rect className="actuator-end" x={BODY + out * ROD} y={6} width={8} height={16} rx={2} />
        <rect className="actuator-body" x={0} y={2} width={BODY} height={24} rx={4} />
      </svg>
      <label className="slider-row">
        <span className="slider-label nowrap">目標位置（mm）</span>
        <input
          type="range"
          min={0}
          max={STROKE_MM}
          step={1}
          value={slider}
          disabled={!connected}
          aria-label={`${device} の目標位置`}
          onChange={(e) => send(Number(e.target.value))}
        />
        <span className="value">{slider.toFixed(0)}</span>
      </label>
      <div className="actuator-buttons">
        <button type="button" disabled={!connected} aria-label={`${device} を縮めきる`} onClick={() => send(0)}>
          縮める
        </button>
        <button type="button" disabled={!connected} aria-label={`${device} を伸ばしきる`} onClick={() => send(STROKE_MM)}>
          伸ばす
        </button>
      </div>
      <label className="slider-row">
        <span className="slider-label nowrap">速さ（mm/s）</span>
        <input
          type="range"
          min={1}
          max={100}
          step={1}
          value={Math.round(mm(speed))}
          disabled={!connected}
          aria-label={`${device} の速さ`}
          onChange={(e) => setSpeed(Number(e.target.value) / 1000)}
        />
        <span className="value">{mm(speed).toFixed(0)}</span>
      </label>
      <p className="reading">
        目標（command）: <strong data-testid={`linear-command-${name}`}>{command === null ? '—' : length(command)}</strong>
      </p>
      <p className="reading">
        ロッドの位置（state）:{' '}
        <strong data-testid={`linear-position-${name}`}>{position === undefined ? '—' : length(position)}</strong>
      </p>
      {Number.isFinite(gap) && (
        <p className="reading range-how" data-testid={`linear-gap-${name}`}>
          {Math.abs(gap) < REACHED_MM ? '目標どおり' : `目標まであと ${Math.abs(gap).toFixed(1)} mm`}
        </p>
      )}
      <p className="reading range-how" data-testid={`linear-velocity-${name}`}>
        {velocity === undefined
          ? '—'
          : `速度 ${fixed(mm(velocity), 1, ' mm/s')}（${fixed(velocity, 4, ' m/s')}）・直動の関節 ${state?.name[0] ?? '—'}`}
      </p>
      <p className="reading range-how" data-testid={`linear-frames-${name}`}>
        座標系 base → {name}_body → {name}_rod（x = {position === undefined ? '—' : fixed(mm(position), 1, ' mm')}）
      </p>
      <p className="reading range-how">
        状態トピック <code>{stateTopic}</code>
      </p>
      <p className="device-note">
        ロッドは回らずに伸び縮みする（直動・prismatic の関節）。JointState の position は角度ではなく長さ（m）で、tf
        では {name}_rod が {name}_body の x 方向にずれる。ストロークは 0〜100 mm で、外の値は端に収める。
      </p>
      <RemapEditor device={device} role="入力トピック" topic={topic} connected={connected} onApply={remap} />
    </section>
  );
}
