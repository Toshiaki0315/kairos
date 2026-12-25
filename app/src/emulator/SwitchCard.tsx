import { useEffect, useRef, useState } from 'react';
import { deviceNode, switchTopic } from '../ros/devices';
import { MessageTypes, type BoolMessage } from '../ros/graph';
import type { RosClient } from '../ros/types';
import { errorMessage, reportUnread } from './errors';
import { RemapEditor } from './RemapEditor';
import { useDeviceTopic } from './useDeviceTopic';

export interface SwitchCardProps {
  client: RosClient;
  name: string;
  connected: boolean;
  onError: (message: string) => void;
  onRemove: () => void;
}

/** Button of one virtual switch (/switches/<name>), which publishes whether it is pressed. */
export function SwitchCard({ client, name, connected, onError, onRemove }: SwitchCardProps) {
  const node = deviceNode('switch', name);
  const [topic, remap] = useDeviceTopic(client, node, switchTopic(name), connected, onError);
  const [pressed, setPressed] = useState(false);
  const [busy, setBusy] = useState(false);
  // What the node publishes, tagged with its topic so a remap shows "—" until the new topic speaks.
  const [reading, setReading] = useState<{ topic: string; value: boolean } | null>(null);
  const received = reading?.topic === topic ? reading.value : null;

  useEffect(
    () =>
      client.subscribe<BoolMessage>(topic, MessageTypes.bool, (message) => setReading({ topic, value: message.data })),
    [client, topic],
  );

  // Whether the value was set here since the node was last asked for its own. The answer is
  // older than that, so it must not put the control back.
  const touched = useRef(false);

  // Reflect the node's current parameter, which may differ from the default.
  useEffect(() => {
    if (!connected) return;
    let cancelled = false;
    touched.current = false;
    client
      .getParameter(node, 'pressed')
      .then((value) => {
        if (!cancelled && !touched.current && typeof value === 'boolean') setPressed(value);
      })
      .catch((e: unknown) => {
        if (!cancelled) reportUnread(e, onError);
      });
    return () => {
      cancelled = true;
    };
  }, [client, connected, node, onError]);

  const toggle = async () => {
    const next = !pressed;
    setBusy(true);
    try {
      await client.setParameter(node, 'pressed', next);
      touched.current = true;
      setPressed(next);
    } catch (e) {
      onError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="device" aria-label={`スイッチ ${name}`}>
      <div className="device-header">
        <h3>
          スイッチ <code>{node}</code>
        </h3>
        <button type="button" className="remove" disabled={!connected} aria-label={`スイッチ ${name} を削除`} onClick={onRemove}>
          削除
        </button>
      </div>
      <button
        type="button"
        className={`switch-button${pressed ? ' pressed' : ''}`}
        aria-pressed={pressed}
        aria-label={`スイッチ ${name} を押す`}
        disabled={!connected || busy}
        onClick={() => void toggle()}
      >
        {pressed ? 'ON（押されている）' : 'OFF（押されていない）'}
      </button>
      <p className="reading" data-testid="switch-state">
        受信値: {received === null ? '—' : String(received)}
      </p>
      <RemapEditor device={`スイッチ ${name}`} role="出力トピック" topic={topic} connected={connected} onApply={remap} />
    </section>
  );
}
