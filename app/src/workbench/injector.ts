import { MessageTypes } from '../ros/graph';

/** Types the injector offers input fields for; any other type is written as JSON. */
export const FORM_TYPES: readonly string[] = [MessageTypes.float32, MessageTypes.bool, MessageTypes.twist];

/** Rates offered for streaming, in Hz. */
export const STREAM_RATES_HZ = [1, 5, 10, 20] as const;

export const MAX_LOG_ENTRIES = 20;

export type Message = Record<string, unknown>;

export function hasForm(messageType: string): boolean {
  return FORM_TYPES.includes(messageType);
}

export function defaultMessage(messageType: string): Message {
  switch (messageType) {
    case MessageTypes.float32:
      return { data: 0 };
    case MessageTypes.bool:
      return { data: false };
    case MessageTypes.twist:
      return { linear: { x: 0, y: 0, z: 0 }, angular: { x: 0, y: 0, z: 0 } };
    default:
      return {};
  }
}

export type ParseResult = { ok: true; message: Message } | { ok: false; error: string };

export function parseMessageJson(text: string): ParseResult {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { ok: false, error: 'JSON として読めません' };
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return { ok: false, error: 'メッセージは { } で囲んだオブジェクトで書いてください' };
  }
  return { ok: true, message: value as Message };
}

/** Why `name` is not a full ROS 2 topic name, or null when it is. */
export function validateTopicName(name: string): string | null {
  if (name === '') return 'トピック名を入力してください';
  if (!name.startsWith('/')) return 'トピック名は / で始めてください';
  if (name.length > 1 && name.endsWith('/')) return 'トピック名の最後に / は付けられません';
  if (name.includes('//')) return '/ を2つ続けることはできません';
  if (/[^A-Za-z0-9_/]/.test(name)) return '英数字・_・/ 以外の文字は使えません';
  if (name.split('/').some((token) => /^\d/.test(token))) return '/ の直後に数字は置けません';
  return null;
}

/** Newest first, at most `max` entries. */
export function appendLog(log: readonly string[], entry: string, max = MAX_LOG_ENTRIES): string[] {
  return [entry, ...log].slice(0, max);
}

/** Pretty JSON with each top-level field on a line and nested objects (vectors) kept on one line. */
export function formatMessage(message: Message): string {
  const fields = Object.entries(message).map(([key, value]) => {
    const inline =
      value !== null && typeof value === 'object' && !Array.isArray(value)
        ? `{ ${Object.entries(value as Message)
            .map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`)
            .join(', ')} }`
        : JSON.stringify(value);
    return `  ${JSON.stringify(key)}: ${inline}`;
  });
  return fields.length === 0 ? '{}' : `{\n${fields.join(',\n')}\n}`;
}
