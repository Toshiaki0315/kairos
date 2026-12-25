import { useEffect, useRef, useState, type FormEvent } from 'react';
import { converterInputTopic, converterOutputTopic, deviceNode } from '../ros/devices';
import { MessageTypes, type BoolMessage, type Float32Message } from '../ros/graph';
import { fixed, orNaN } from '../ros/numbers';
import type { RosClient } from '../ros/types';
import { errorMessage, reportUnread } from './errors';
import { RemapEditor } from './RemapEditor';
import { useDeviceTopic } from './useDeviceTopic';

const DEFAULT_THRESHOLD = 30;

/** above: true at or above the threshold (hot). below: true at or below it (too close). */
type Mode = 'above' | 'below';
const MODES: { value: Mode; label: string; operator: string }[] = [
  { value: 'above', label: '以上で true（>=）', operator: '>=' },
  { value: 'below', label: '以下で true（<=）', operator: '<=' },
];
const isMode = (value: unknown): value is Mode => MODES.some((m) => m.value === value);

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
  const [mode, setMode] = useState<Mode>('above');
  const [draft, setDraft] = useState(String(DEFAULT_THRESHOLD));
  // Values are tagged with their topic, so a remap shows "—" until the new topic speaks.
  const [input, setInput] = useState<{ topic: string; value: number } | null>(null);
  const [output, setOutput] = useState<{ topic: string; value: boolean } | null>(null);
  const inputValue = input?.topic === inputTopic ? input.value : null;
  const outputValue = output?.topic === outputTopic ? output.value : null;

  useEffect(
    () =>
      client.subscribe<Float32Message>(inputTopic, MessageTypes.float32, (message) =>
        setInput({ topic: inputTopic, value: orNaN(message.data) }),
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

  // What the user has already changed here: a slow first read must not put the old value back.
  const touched = useRef({ threshold: false, mode: false });

  useEffect(() => {
    if (!connected) return;
    let cancelled = false;
    Promise.all([client.getParameter(node, 'threshold'), client.getParameter(node, 'mode')])
      .then(([thresholdValue, modeValue]) => {
        if (cancelled) return;
        if (typeof thresholdValue === 'number' && !touched.current.threshold) {
          setThreshold(thresholdValue);
          setDraft(String(thresholdValue));
        }
        if (isMode(modeValue) && !touched.current.mode) setMode(modeValue);
      })
      .catch((e: unknown) => {
        if (!cancelled) reportUnread(e, onError);
      });
    return () => {
      cancelled = true;
    };
  }, [client, connected, node, onError]);

  const changeMode = async (next: Mode) => {
    touched.current.mode = true;
    try {
      await client.setParameter(node, 'mode', next);
      setMode(next);
    } catch (error) {
      onError(errorMessage(error));
    }
  };

  const operator = MODES.find((m) => m.value === mode)!.operator;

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
        入力 {operator} {threshold} → true、それ以外 → false
      </p>
      <form className="threshold-row" onSubmit={applyThreshold}>
        <select
          aria-label={`${device} の条件`}
          value={mode}
          disabled={!connected}
          onChange={(e) => void changeMode(e.target.value as Mode)}
        >
          {MODES.map((m) => (
            <option key={m.value} value={m.value}>
              {m.label}
            </option>
          ))}
        </select>
        <input
          type="number"
          step="any"
          aria-label={`${device} のしきい値`}
          value={draft}
          disabled={!connected}
          onChange={(e) => {
            touched.current.threshold = true;
            setDraft(e.target.value);
          }}
        />
        <button type="submit" disabled={!connected || !draftValid}>
          しきい値を設定
        </button>
      </form>
      <p className="reading" data-testid="converter-input">
        入力: {inputValue === null ? '—' : fixed(inputValue, 1)}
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
