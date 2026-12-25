import { useEffect, useEffectEvent, useId, useMemo, useRef, useState } from 'react';
import { MessageTypes, type TwistMessage } from '../ros/graph';
import type { RosClient } from '../ros/types';
import {
  FORM_TYPES,
  STREAM_RATES_HZ,
  appendLog,
  defaultMessage,
  formatMessage,
  hasForm,
  parseMessageJson,
  validateTopicName,
  type Message,
} from './injector';
import { TopicStreamer } from './TopicStreamer';

/** Asks the injector to target a topic; a new `seq` applies it again. */
export interface InjectorPreset {
  topic: string;
  type: string;
  seq: number;
}

export interface TopicInjectorProps {
  client: RosClient;
  connected: boolean;
  /** Topics currently in the ROS graph, offered as suggestions. */
  topics: readonly { name: string; type: string }[];
  preset: InjectorPreset | null;
}

const clock = () => new Date().toLocaleTimeString('ja-JP', { hour12: false });

/**
 * Publishes hand-written messages to any topic, once or at a fixed rate, so
 * learners can drive a motor without the controller, feed fake sensor values,
 * or see two publishers fight over one topic.
 */
export function TopicInjector({ client, connected, topics, preset }: TopicInjectorProps) {
  const listId = useId();
  const [topic, setTopic] = useState('');
  const [messageType, setMessageType] = useState<string>(MessageTypes.float32);
  const [message, setMessage] = useState<Message>(() => defaultMessage(MessageTypes.float32));
  const [json, setJson] = useState('{}');
  const [rateHz, setRateHz] = useState<number>(10);
  const [streaming, setStreaming] = useState(false);
  const [log, setLog] = useState<string[]>([]);

  const streamer = useMemo(() => new TopicStreamer(client), [client]);
  useEffect(() => () => streamer.dispose(), [streamer]);

  const form = hasForm(messageType);
  const parsed = form ? ({ ok: true, message } as const) : parseMessageJson(json);
  // The streamer reads the message being edited at every tick, so keep the latest valid one at hand.
  const latest = useRef<Message>(message);
  const latestValid = parsed.ok ? parsed.message : null;
  useEffect(() => {
    if (latestValid) latest.current = latestValid;
  }, [latestValid]);

  const topicError = topic === '' ? null : validateTopicName(topic);
  const error = topicError ?? (parsed.ok ? null : parsed.error);
  const canSend = connected && topic !== '' && error === null;

  const stopStreaming = (note?: string) => {
    if (!streamer.isStreaming()) return;
    streamer.stop();
    setStreaming(false);
    if (note) setLog((prev) => appendLog(prev, `${clock()} ${note}`));
  };

  const retarget = (nextTopic: string, nextType: string) => {
    stopStreaming(`${topic} への連続送信を停止`);
    setTopic(nextTopic);
    if (nextType !== messageType) {
      setMessageType(nextType);
      setMessage(defaultMessage(nextType));
      setJson(formatMessage(defaultMessage(nextType)));
    }
  };

  const onTopicChange = (name: string) => {
    const known = topics.find((t) => t.name === name);
    retarget(name, known?.type ?? messageType);
  };

  // Only a new request (a new seq) retargets, not every render.
  const applyPreset = useEffectEvent(() => {
    if (preset) retarget(preset.topic, preset.type);
  });
  const presetSeq = preset?.seq;
  // Both effects must also stop the streamer, an external system, so they cannot be done while
  // rendering; the state updates that come with it are the point.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => applyPreset(), [presetSeq]);

  const onDisconnected = useEffectEvent(() => stopStreaming());
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!connected) onDisconnected();
  }, [connected]);

  const sendOnce = () => {
    if (!canSend || !parsed.ok) return;
    streamer.sendOnce(topic, messageType, parsed.message);
    setLog((prev) => appendLog(prev, `${clock()} ${topic} ← ${JSON.stringify(parsed.message)}`));
  };

  const startStreaming = () => {
    if (!canSend) return;
    streamer.start(topic, messageType, () => latest.current, rateHz);
    setStreaming(true);
    setLog((prev) => appendLog(prev, `${clock()} ${topic} へ ${rateHz} Hz で連続送信を開始`));
  };

  const typeOptions = [...new Set([...FORM_TYPES, ...topics.map((t) => t.type), messageType])];

  return (
    <div className="injector">
      <div className="injector-target">
        <label>
          トピック名
          <input
            role="combobox"
            aria-label="トピック名"
            list={listId}
            value={topic}
            placeholder="例: /motors/main/cmd_vel"
            onChange={(e) => onTopicChange(e.target.value)}
          />
        </label>
        <datalist id={listId}>
          {topics.map((t) => (
            <option key={t.name} value={t.name} />
          ))}
        </datalist>
        <label>
          型
          <select
            aria-label="メッセージ型"
            value={messageType}
            onChange={(e) => retarget(topic, e.target.value)}
          >
            {typeOptions.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="injector-body">
        <div className="injector-message">
          {form ? (
            <>
              <MessageFields type={messageType} message={message} onChange={setMessage} />
              <pre className="payload" data-testid="message-preview">
                {formatMessage(message)}
              </pre>
            </>
          ) : (
            <label className="json-editor">
              メッセージ (JSON)
              <textarea
                aria-label="メッセージ (JSON)"
                value={json}
                spellCheck={false}
                onChange={(e) => setJson(e.target.value)}
              />
            </label>
          )}
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <div className="injector-actions">
            <button type="button" className="primary" disabled={!canSend} onClick={sendOnce}>
              単発送信
            </button>
            <select
              aria-label="送信レート"
              value={rateHz}
              disabled={streaming}
              onChange={(e) => setRateHz(Number(e.target.value))}
            >
              {STREAM_RATES_HZ.map((hz) => (
                <option key={hz} value={hz}>
                  {hz} Hz
                </option>
              ))}
            </select>
            {streaming ? (
              <button type="button" className="danger" onClick={() => stopStreaming(`${topic} への連続送信を停止`)}>
                停止
              </button>
            ) : (
              <button type="button" disabled={!canSend} onClick={startStreaming}>
                連続送信
              </button>
            )}
          </div>
        </div>
        <ol className="injector-log" aria-label="送信ログ">
          {log.map((entry, i) => (
            <li key={`${log.length - i}`}>{entry}</li>
          ))}
        </ol>
      </div>
    </div>
  );
}

interface NumberInputProps {
  label: string;
  value: number;
  onChange: (value: number) => void;
}

/**
 * Passes on what is typed whenever it is a number, and leaves the text alone meanwhile: written
 * back as a number, "-" and "0.0" would turn into 0 before the rest of -5 or 0.05 is typed.
 */
function NumberInput({ label, value, onChange }: NumberInputProps) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      type="number"
      aria-label={label}
      step="0.1"
      value={draft ?? String(value)}
      onChange={(e) => {
        const text = e.target.value;
        setDraft(text);
        // The browser gives "" for what is not a number (yet).
        if (text !== '') onChange(Number(text));
      }}
      onBlur={() => setDraft(null)}
    />
  );
}

interface MessageFieldsProps {
  type: string;
  message: Message;
  onChange: (message: Message) => void;
}

function MessageFields({ type, message, onChange }: MessageFieldsProps) {
  if (type === MessageTypes.float32) {
    return (
      <label className="field">
        data
        <NumberInput label="data" value={Number(message.data ?? 0)} onChange={(data) => onChange({ data })} />
      </label>
    );
  }
  if (type === MessageTypes.bool) {
    return (
      <label className="field">
        <input
          type="checkbox"
          aria-label="data"
          checked={message.data === true}
          onChange={(e) => onChange({ data: e.target.checked })}
        />
        data（true で送信）
      </label>
    );
  }
  const twist = message as unknown as TwistMessage;
  const slider = (label: string, value: number, range: number, unit: string, update: (v: number) => Message) => (
    <label className="field">
      <span>
        {label} = {value.toFixed(1)} {unit}
      </span>
      <input
        type="range"
        aria-label={label}
        min={-range}
        max={range}
        step={0.1}
        value={value}
        onChange={(e) => onChange(update(Number(e.target.value)))}
      />
    </label>
  );
  return (
    <>
      {slider('linear.x', twist.linear.x ?? 0, 1, 'm/s', (x) => ({ ...twist, linear: { ...twist.linear, x } }))}
      {slider('angular.z', twist.angular.z ?? 0, 2, 'rad/s', (z) => ({ ...twist, angular: { ...twist.angular, z } }))}
    </>
  );
}
