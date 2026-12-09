import { useEffect, useState, type FormEvent } from 'react';
import { converterInputTopic, converterOutputTopic, deviceNode } from '../ros/devices';
import { MessageTypes, type BoolMessage, type Float32Message } from '../ros/graph';
import type { RosClient } from '../ros/types';
import { errorMessage } from './errors';
import { RemapEditor } from './RemapEditor';
import { useDeviceTopic } from './useDeviceTopic';

const DEFAULT_THRESHOLD = 30;

export interface ConverterCardProps {
  client: RosClient;
  name: string;
  connected: boolean;
  onError: (message: string) => void;
  onRemove: () => void;
}

/** One threshold converter (/converters/<name>): a number in, true or false out. */
export function ConverterCard({ client, name, connected, onError, onRemove }: ConverterCardProps) {
  const node = deviceNode('converter', name);
  const device = `変換ノード ${name}`;
  const [inputTopic, remapInput] = useDeviceTopic(client, node, converterInputTopic(name), connected, onError);
  const [outputTopic, remapOutput] = useDeviceTopic(
    client,
    node,
    converterOutputTopic(name),
    connected,
    onError,
    'output_topic',
  );
  const [threshold, setThreshold] = useState(DEFAULT_THRESHOLD);
  const [draft, setDraft] = useState(String(DEFAULT_THRESHOLD));
  // Values are tagged with their topic, so a remap shows "—" until the new topic speaks.
  const [input, setInput] = useState<{ topic: string; value: number } | null>(null);
  const [output, setOutput] = useState<{ topic: string; value: boolean } | null>(null);
  const inputValue = input?.topic === inputTopic ? input.value : null;
  const outputValue = output?.topic === outputTopic ? output.value : null;

  useEffect(
    () =>
      client.subscribe<Float32Message>(inputTopic, MessageTypes.float32, (message) =>
        setInput({ topic: inputTopic, value: message.data }),
      ),
    [client, inputTopic],
  );

  useEffect(
    () =>
      client.subscribe<BoolMessage>(outputTopic, MessageTypes.bool, (message) =>
        setOutput({ topic: outputTopic, value: message.data }),
      ),
    [client, outputTopic],
  );

  useEffect(() => {
    if (!connected) return;
    let cancelled = false;
    client
      .getParameter(node, 'threshold')
      .then((value) => {
        if (!cancelled && typeof value === 'number') {
          setThreshold(value);
          setDraft(String(value));
        }
      })
      .catch((e: unknown) => {
        if (!cancelled) onError(errorMessage(e));
      });
    return () => {
      cancelled = true;
    };
  }, [client, connected, node, onError]);

  const draftValue = Number(draft);
  const draftValid = draft.trim() !== '' && Number.isFinite(draftValue);

  const applyThreshold = async (e: FormEvent) => {
    e.preventDefault();
    if (!draftValid) return;
    try {
      await client.setParameter(node, 'threshold', draftValue);
      setThreshold(draftValue);
    } catch (error) {
      onError(errorMessage(error));
    }
  };

  return (
    <section className="device" aria-label={device}>
      <div className="device-header">
        <h3>
          変換ノード <code>{node}</code>
        </h3>
        <button type="button" className="remove" disabled={!connected} aria-label={`${device} を削除`} onClick={onRemove}>
          削除
        </button>
      </div>
      <p className="logic" data-testid="converter-rule">
        入力 &gt;= {threshold} → true、それ以外 → false
      </p>
      <form className="threshold-row" onSubmit={applyThreshold}>
        <input
          type="number"
          step="any"
          aria-label={`${device} のしきい値`}
          value={draft}
          disabled={!connected}
          onChange={(e) => setDraft(e.target.value)}
        />
        <button type="submit" disabled={!connected || !draftValid}>
          しきい値を設定
        </button>
      </form>
      <p className="reading" data-testid="converter-input">
        入力: {inputValue === null ? '—' : inputValue.toFixed(1)}
      </p>
      <p className="reading" data-testid="converter-output">
        出力: {outputValue === null ? '—' : String(outputValue)}
      </p>
      <RemapEditor
        device={device}
        role="入力トピック"
        topic={inputTopic}
        connected={connected}
        onApply={remapInput}
        changeLabel={`${device} の入力トピックを変更`}
      />
      <RemapEditor
        device={device}
        role="出力トピック"
        topic={outputTopic}
        connected={connected}
        onApply={remapOutput}
        changeLabel={`${device} の出力トピックを変更`}
      />
    </section>
  );
}
