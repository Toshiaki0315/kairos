import { useRef, useState } from 'react';
import { errorMessage } from '../emulator/errors';
import {
  ParameterType,
  listParameters,
  parameterTypeName,
  type AnyParameterValue,
  type NodeParameter,
} from '../ros/parameters';
import type { ParameterValue, RosClient } from '../ros/types';

export interface ParameterPanelProps {
  client: RosClient;
  connected: boolean;
  /** Nodes whose parameters can be read (they serve list_parameters). */
  nodes: readonly string[];
}

/** Types the panel can write: setParameter sends numbers as doubles. */
const TEXT_EDITABLE = new Set<number>([ParameterType.DOUBLE, ParameterType.STRING, ParameterType.STRING_ARRAY]);

function toText(value: AnyParameterValue | undefined): string {
  if (value === undefined) return '';
  return Array.isArray(value) ? value.join(', ') : String(value);
}

type Parsed = { ok: true; value: ParameterValue } | { ok: false; error: string };

function parseText(parameter: NodeParameter, text: string): Parsed {
  switch (parameter.type) {
    case ParameterType.DOUBLE: {
      const value = Number(text.trim());
      return text.trim() === '' || Number.isNaN(value)
        ? { ok: false, error: `${parameter.name} には数値を入力してください` }
        : { ok: true, value };
    }
    case ParameterType.STRING_ARRAY:
      return { ok: true, value: text.split(',').map((t) => t.trim()).filter((t) => t !== '') };
    default:
      return { ok: true, value: text };
  }
}

type Notice = { kind: 'status' | 'alert'; text: string } | null;

/** Reads and changes the parameters of any node, the way `ros2 param` does. */
export function ParameterPanel({ client, connected, nodes }: ParameterPanelProps) {
  const [node, setNode] = useState('');
  const [parameters, setParameters] = useState<NodeParameter[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  // Ignores answers for a node the user has already left.
  const current = useRef('');

  const load = async (target: string) => {
    current.current = target;
    setNotice(null);
    if (target === '') {
      setParameters([]);
      return;
    }
    setLoading(true);
    try {
      const listed = await listParameters(client, target);
      if (current.current !== target) return;
      setParameters(listed);
      setDrafts(Object.fromEntries(listed.map((p) => [p.name, toText(p.value)])));
    } catch (e) {
      if (current.current !== target) return;
      setParameters([]);
      setNotice({ kind: 'alert', text: errorMessage(e) });
    } finally {
      if (current.current === target) setLoading(false);
    }
  };

  const onPick = (target: string) => {
    setNode(target);
    void load(target);
  };

  const showValue = (name: string, value: AnyParameterValue | undefined) =>
    setParameters((prev) => prev.map((p) => (p.name === name ? { ...p, value } : p)));

  // The new value shows at once and goes back to the old one if the node rejects it.
  const apply = async (parameter: NodeParameter, value: ParameterValue) => {
    const target = node;
    setNotice(null);
    showValue(parameter.name, value);
    try {
      await client.setParameter(target, parameter.name, value);
      // Another node may be shown by now, perhaps with a parameter of the same name.
      if (current.current !== target) return;
      setNotice({ kind: 'status', text: `${parameter.name} を ${toText(value) || '（空）'} に設定しました` });
    } catch (e) {
      if (current.current !== target) return;
      showValue(parameter.name, parameter.value);
      setNotice({ kind: 'alert', text: errorMessage(e) });
    }
  };

  const submitText = (parameter: NodeParameter) => {
    const parsed = parseText(parameter, drafts[parameter.name] ?? '');
    if (!parsed.ok) {
      setNotice({ kind: 'alert', text: parsed.error });
      return;
    }
    void apply(parameter, parsed.value);
  };

  const editor = (parameter: NodeParameter) => {
    if (parameter.type === ParameterType.BOOL) {
      return (
        <input
          type="checkbox"
          aria-label={parameter.name}
          checked={parameter.value === true}
          disabled={!connected}
          onChange={(e) => void apply(parameter, e.target.checked)}
        />
      );
    }
    if (TEXT_EDITABLE.has(parameter.type)) {
      return (
        <form
          className="parameter-edit"
          onSubmit={(e) => {
            e.preventDefault();
            submitText(parameter);
          }}
        >
          <input
            type="text"
            aria-label={parameter.name}
            value={drafts[parameter.name] ?? ''}
            spellCheck={false}
            placeholder={parameter.type === ParameterType.STRING_ARRAY ? 'カンマ区切り' : undefined}
            onChange={(e) => setDrafts((prev) => ({ ...prev, [parameter.name]: e.target.value }))}
          />
          <button type="submit" disabled={!connected} aria-label={`${parameter.name} を設定`}>
            設定
          </button>
        </form>
      );
    }
    return <code>{toText(parameter.value)}</code>;
  };

  return (
    <div className="parameter-panel">
      <div className="injector-target">
        <label>
          ノード
          <select aria-label="ノード" value={node} disabled={!connected} onChange={(e) => onPick(e.target.value)}>
            <option value="">選択してください</option>
            {nodes.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <button type="button" disabled={!connected || node === '' || loading} onClick={() => void load(node)}>
          再読み込み
        </button>
      </div>
      {notice && (
        <p role={notice.kind} className={notice.kind === 'alert' ? 'error' : 'notice'}>
          {notice.text}
        </p>
      )}
      {parameters.length > 0 && (
        <table className="parameter-table">
          <thead>
            <tr>
              <th>名前</th>
              <th>型</th>
              <th>値</th>
            </tr>
          </thead>
          <tbody>
            {parameters.map((parameter) => (
              <tr key={parameter.name}>
                <td>
                  <code>{parameter.name}</code>
                </td>
                <td>{parameterTypeName(parameter.type)}</td>
                <td>{editor(parameter)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
