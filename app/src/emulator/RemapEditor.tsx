import { useState, type FormEvent } from 'react';

export interface RemapEditorProps {
  /** e.g. "距離センサー front"; used in the accessible names. */
  device: string;
  /** e.g. "出力トピック" or "入力トピック". */
  role: string;
  topic: string;
  connected: boolean;
  /** Resolves true when the device accepted the new topic. */
  onApply: (topic: string) => Promise<boolean>;
  /** Accessible name of the change button, for a device with more than one topic. Default: "<device> の結線を変更". */
  changeLabel?: string;
}

/** Shows the topic a device uses and lets the user rewire it (remap at runtime). */
export function RemapEditor({ device, role, topic, connected, onApply, changeLabel }: RemapEditorProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(topic);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (await onApply(draft.trim())) setEditing(false);
  };

  if (!editing) {
    return (
      <div className="remap">
        <span className="remap-role">{role}</span> <code>{topic}</code>
        <button
          type="button"
          className="link"
          disabled={!connected}
          aria-label={changeLabel ?? `${device} の結線を変更`}
          onClick={() => {
            setDraft(topic);
            setEditing(true);
          }}
        >
          結線変更
        </button>
      </div>
    );
  }

  return (
    <form className="remap remap-editing" onSubmit={submit}>
      <input
        type="text"
        aria-label={`${device} の${role}`}
        value={draft}
        spellCheck={false}
        onChange={(e) => setDraft(e.target.value)}
      />
      <button type="submit" disabled={!connected || draft.trim() === ''}>
        適用
      </button>
      <button type="button" onClick={() => setEditing(false)}>
        キャンセル
      </button>
    </form>
  );
}
