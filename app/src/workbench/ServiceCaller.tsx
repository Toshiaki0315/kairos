import { useState } from 'react';
import type { RosClient, ServiceCall } from '../ros/types';
import { errorMessage } from '../emulator/errors';
import { appendLog, formatMessage, parseMessageJson, type Message } from './injector';

export interface ServiceCallerProps {
  client: RosClient;
  connected: boolean;
  /** Services currently in the ROS graph. */
  services: readonly { name: string; type: string }[];
  /** Told of each call that was answered, also when the answer is a refusal. */
  onCalled?: (call: ServiceCall) => void;
}

/** Requests worth starting from, by service type; anything else starts as {}. */
const EXAMPLE_REQUESTS: Record<string, Message> = {
  'kairos_interfaces/srv/AddDevice': { kind: 'sensor', name: 'rear' },
  'kairos_interfaces/srv/RemoveDevice': { kind: 'sensor', name: 'rear' },
};

export function exampleRequest(serviceType: string): Message {
  return EXAMPLE_REQUESTS[serviceType] ?? {};
}

const clock = () => new Date().toLocaleTimeString('ja-JP', { hour12: false });

type Outcome = { ok: true; response: unknown } | { ok: false; error: string };

/**
 * Calls any service in the graph with a request written as JSON, so learners can
 * see the request/response pattern next to the publish/subscribe one.
 */
export function ServiceCaller({ client, connected, services, onCalled }: ServiceCallerProps) {
  const [service, setService] = useState('');
  const [request, setRequest] = useState('{}');
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [log, setLog] = useState<string[]>([]);

  const serviceType = services.find((s) => s.name === service)?.type ?? '';
  const parsed = parseMessageJson(request);
  const canCall = connected && service !== '' && serviceType !== '' && parsed.ok && !busy;

  const onPick = (name: string) => {
    setService(name);
    setOutcome(null);
    const type = services.find((s) => s.name === name)?.type ?? '';
    setRequest(formatMessage(exampleRequest(type)));
  };

  const call = async () => {
    if (!canCall || !parsed.ok) return;
    setBusy(true);
    try {
      const response = await client.callService<unknown>(service, serviceType, parsed.message);
      setOutcome({ ok: true, response });
      onCalled?.({ service, request: parsed.message, response });
      setLog((prev) => appendLog(prev, `${clock()} ${service} → 成功`));
    } catch (e) {
      const error = errorMessage(e);
      setOutcome({ ok: false, error });
      setLog((prev) => appendLog(prev, `${clock()} ${service} → 失敗: ${error}`));
    } finally {
      setBusy(false);
    }
  };

  const error = service !== '' && !parsed.ok ? parsed.error : outcome?.ok === false ? outcome.error : null;

  return (
    <div className="injector service-caller">
      <div className="injector-target">
        <label>
          サービス
          <select aria-label="サービス" value={service} onChange={(e) => onPick(e.target.value)}>
            <option value="">選択してください</option>
            {services.map((s) => (
              <option key={s.name} value={s.name}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        {serviceType && <code className="service-type">{serviceType}</code>}
      </div>

      <div className="injector-body">
        <div className="injector-message">
          <label className="json-editor">
            リクエスト (JSON)
            <textarea
              aria-label="リクエスト (JSON)"
              value={request}
              spellCheck={false}
              disabled={service === ''}
              onChange={(e) => setRequest(e.target.value)}
            />
          </label>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <div className="injector-actions">
            <button type="button" className="primary" disabled={!canCall} onClick={call}>
              呼び出す
            </button>
          </div>
        </div>
        <div className="injector-message">
          <pre className="payload service-response" aria-label="レスポンス">
            {outcome?.ok ? JSON.stringify(outcome.response, null, 2) : 'レスポンスはここに表示されます'}
          </pre>
          <ol className="injector-log" aria-label="呼び出しログ">
            {log.map((entry, i) => (
              <li key={`${log.length - i}`}>{entry}</li>
            ))}
          </ol>
        </div>
      </div>
    </div>
  );
}
