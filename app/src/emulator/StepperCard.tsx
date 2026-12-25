import { useEffect, useRef, useState } from 'react';
import { deviceNode, stepperStateTopic, stepperTopic } from '../ros/devices';
import { MessageTypes, type JointStateMessage } from '../ros/graph';
import { fixed, orNaN } from '../ros/numbers';
import type { RosClient, RosPublisher } from '../ros/types';
import { RemapEditor } from './RemapEditor';
import { useDeviceTopic } from './useDeviceTopic';
import { useNumberParameter } from './useNumberParameter';

export interface StepperCardProps {
  client: RosClient;
  name: string;
  connected: boolean;
  onError: (message: string) => void;
  onRemove: () => void;
}

/** 200 steps of 1.8° per revolution, as kairos_nodes/stepper.py turns. */
const STEPS_PER_REVOLUTION = 200;
const STEP_ANGLE = (2 * Math.PI) / STEPS_PER_REVOLUTION;
/** The step counts the buttons send: a step, a quarter turn, a whole turn, both ways. */
const STEP_BUTTONS = [-200, -50, -1, 1, 50, 200];
const DIAL = 40;

const degrees = (radians: number) => (radians * 180) / Math.PI;

/**
 * One virtual stepper motor (/steppers/<name>). The buttons send it step counts (std_msgs/Int32)
 * and the slider sets how fast it steps; the card shows the sensor_msgs/JointState it sends: the
 * angle it has counted to and how fast it is stepping.
 */
export function StepperCard({ client, name, connected, onError, onRemove }: StepperCardProps) {
  const node = deviceNode('stepper', name);
  const device = `ステッピングモーター ${name}`;
  const [topic, remap] = useDeviceTopic(client, node, stepperTopic(name), connected, onError);
  const [rate, setRate] = useNumberParameter(client, node, 'step_rate', 100, connected, onError);
  const publisher = useRef<RosPublisher | null>(null);
  const [state, setState] = useState<JointStateMessage | null>(null);
  const stateTopic = stepperStateTopic(name);

  // Send on whatever topic the motor listens to now.
  useEffect(() => {
    const opened = client.createPublisher(topic, MessageTypes.int32);
    publisher.current = opened;
    return () => {
      opened.close();
      if (publisher.current === opened) publisher.current = null;
    };
  }, [client, topic]);

  useEffect(
    () => client.subscribe<JointStateMessage>(stateTopic, MessageTypes.jointState, setState),
    [client, stateTopic],
  );

  const position = state?.position[0];
  const velocity = state?.velocity[0];
  const needle = Number.isFinite(position) ? position! : 0;

  return (
    <section className="device" aria-label={device}>
      <div className="device-header">
        <h3>
          ステッピングモーター <code>{node}</code>
        </h3>
        <button type="button" className="remove" disabled={!connected} aria-label={`${device} を削除`} onClick={onRemove}>
          削除
        </button>
      </div>
      <div className="stepper">
        <svg
          className="stepper-dial"
          viewBox={`${-DIAL - 4} ${-DIAL - 4} ${2 * DIAL + 8} ${2 * DIAL + 8}`}
          role="img"
          aria-label={`${device} の角度`}
        >
          <circle className="stepper-face" cx={0} cy={0} r={DIAL} />
          {/* 0° is up; a positive angle turns counterclockwise. */}
          <line className="stepper-zero" x1={0} y1={-DIAL + 6} x2={0} y2={-DIAL} />
          <line
            className="stepper-needle"
            x1={0}
            y1={0}
            x2={-Math.sin(needle) * (DIAL - 6)}
            y2={-Math.cos(needle) * (DIAL - 6)}
          />
        </svg>
        <div className="stepper-buttons">
          {STEP_BUTTONS.map((steps) => {
            const label = `${steps > 0 ? '+' : ''}${steps}`;
            return (
              <button
                key={steps}
                type="button"
                disabled={!connected}
                aria-label={`${device} に ${label} ステップ送る`}
                onClick={() => publisher.current?.publish({ data: steps })}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>
      <label className="slider-row">
        <span className="slider-label">速さ（ステップ/秒）</span>
        <input
          type="range"
          min={10}
          max={1000}
          step={10}
          value={rate}
          disabled={!connected}
          aria-label={`${device} の速さ`}
          onChange={(e) => setRate(Number(e.target.value))}
        />
        <span className="value">{rate.toFixed(0)}</span>
      </label>
      <p className="reading">
        数えた角度:{' '}
        <strong data-testid={`stepper-position-${name}`}>
          {position === undefined
            ? '—'
            : `${fixed(degrees(orNaN(position)), 1, '°')}（${fixed(position, 4, ' rad')}）＝ ${fixed(orNaN(position) / STEP_ANGLE, 0, ' ステップ')}`}
        </strong>
      </p>
      <p className="reading range-how" data-testid={`stepper-velocity-${name}`}>
        {velocity === undefined
          ? '—'
          : `速度 ${fixed(velocity, 2, ' rad/s')}（${fixed(degrees(orNaN(velocity)), 1, '°/s')}）・関節 ${state?.name[0] ?? '—'}`}
      </p>
      <p className="reading range-how">
        状態トピック <code>{stateTopic}</code>
      </p>
      <p className="device-note">
        1 ステップで 1.8°（1 回転 200 ステップ）。位置を測るセンサーはなく、JointState
        の角度は「何ステップ回したか」を数えたもの（オープンループ）。サーボは角度を受けて、その角度へ回る。
      </p>
      <RemapEditor device={device} role="入力トピック" topic={topic} connected={connected} onApply={remap} />
    </section>
  );
}
