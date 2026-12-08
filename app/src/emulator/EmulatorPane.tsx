import { useEffect, useMemo, useState } from 'react';
import { RosNodes, RosTopics, type Float32Message, type TwistMessage } from '../ros/graph';
import type { RosClient, RosConnectionState } from '../ros/types';
import { LatestValueSender } from './LatestValueSender';
import { MotorWheel } from './MotorWheel';
import { describeMotion } from './motor';

export interface EmulatorPaneProps {
  client: RosClient;
  connectionState: RosConnectionState;
}

const DEFAULT_DISTANCE = 50;

export function EmulatorPane({ client, connectionState }: EmulatorPaneProps) {
  const connected = connectionState === 'connected';
  const [distance, setDistance] = useState(DEFAULT_DISTANCE);
  const [safetyEnabled, setSafetyEnabled] = useState(true);
  const [measuredDistance, setMeasuredDistance] = useState<number | null>(null);
  const [linearX, setLinearX] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const distanceSender = useMemo(
    () =>
      new LatestValueSender<number>(
        (value) => client.setParameter(RosNodes.distanceSensor, 'distance', value),
        (e) => setError(e.message),
      ),
    [client],
  );

  // roslib queues subscriptions until connected and restores them after reconnecting.
  useEffect(() => {
    const unsubscribeDistance = client.subscribe<Float32Message>(
      RosTopics.distance.name,
      RosTopics.distance.type,
      (message) => setMeasuredDistance(message.data),
    );
    const unsubscribeCmdVel = client.subscribe<TwistMessage>(
      RosTopics.cmdVel.name,
      RosTopics.cmdVel.type,
      (message) => setLinearX(message.linear.x),
    );
    return () => {
      unsubscribeDistance();
      unsubscribeCmdVel();
    };
  }, [client]);

  // Reflect the nodes' current parameters, which may differ from the defaults.
  useEffect(() => {
    if (!connected) return;
    let cancelled = false;
    void Promise.all([
      client.getParameter(RosNodes.distanceSensor, 'distance'),
      client.getParameter(RosNodes.safetyController, 'enabled'),
    ])
      .then(([currentDistance, enabled]) => {
        if (cancelled) return;
        if (typeof currentDistance === 'number') setDistance(currentDistance);
        if (typeof enabled === 'boolean') setSafetyEnabled(enabled);
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      cancelled = true;
    };
  }, [client, connected]);

  const onDistanceChange = (value: number) => {
    setError(null);
    setDistance(value);
    distanceSender.push(value);
  };

  const onSafetyChange = (enabled: boolean) => {
    setError(null);
    setSafetyEnabled(enabled);
    client.setParameter(RosNodes.safetyController, 'enabled', enabled).catch((e: unknown) => {
      setSafetyEnabled(!enabled);
      setError(e instanceof Error ? e.message : String(e));
    });
  };

  return (
    <div className="emulator">
      <section className="device">
        <h3>距離センサー <code>/virtual_distance_sensor</code></h3>
        <label className="slider-row">
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={distance}
            disabled={!connected}
            aria-label="距離センサー"
            onChange={(e) => onDistanceChange(Number(e.target.value))}
          />
          <span className="value">{distance.toFixed(0)} cm</span>
        </label>
        <p className="reading">
          受信値 <code>/sensor/distance</code>:{' '}
          <strong data-testid="measured-distance">
            {measuredDistance === null ? '—' : `${measuredDistance.toFixed(1)} cm`}
          </strong>
        </p>
      </section>

      <section className="device">
        <h3>安全制御 <code>/safety_controller</code></h3>
        <label className="toggle-row">
          <input
            type="checkbox"
            checked={safetyEnabled}
            disabled={!connected}
            aria-label="安全制御"
            onChange={(e) => onSafetyChange(e.target.checked)}
          />
          {safetyEnabled ? '有効（20 cm 以下で停止）' : '無効（障害物を無視）'}
        </label>
      </section>

      <section className="device">
        <h3>モーター <code>/virtual_motor</code></h3>
        <div className="motor">
          <MotorWheel linearX={linearX} />
          <div>
            <p data-testid="motor-motion" className={`motion motion-${describeMotion(linearX)}`}>
              {describeMotion(linearX)}
            </p>
            <p data-testid="motor-speed" className="reading">
              linear.x = {linearX.toFixed(2)}
            </p>
          </div>
        </div>
      </section>

      {error && (
        <p role="alert" className="error-message">
          {error}
        </p>
      )}
    </div>
  );
}
