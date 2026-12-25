import { useEffect, useRef, useState } from 'react';
import { errorMessage } from '../emulator/errors';
import { ActionConnectionLostError, type ActionGoal, type ActionStatus, type RosClient } from '../ros/types';
import { appendLog, formatMessage, parseMessageJson, type Message } from './injector';

export interface ActionPanelProps {
  client: RosClient;
  connected: boolean;
  /** Actions currently in the ROS graph. */
  actions: readonly { name: string; type: string }[];
}

/** Goals worth starting from, by action type; anything else starts as {}. */
const EXAMPLE_GOALS: Record<string, Message> = {
  'kairos_interfaces/action/MoveServo': { angle: 30, speed: 30 },
};

export function exampleGoal(actionType: string): Message {
  return EXAMPLE_GOALS[actionType] ?? {};
}

type Phase = 'idle' | 'running' | 'canceling' | ActionStatus | 'failed';

const PHASE_LABELS: Record<Phase, string> = {
  idle: '待機中',
  running: '実行中',
  canceling: 'キャンセル中',
  succeeded: '成功 (SUCCEEDED)',
  canceled: 'キャンセル (CANCELED)',
  aborted: '中断 (ABORTED)',
  failed: '失敗',
};
const LOG_LABELS: Record<ActionStatus, string> = { succeeded: '成功', canceled: 'キャンセル', aborted: '中断' };

const CONNECTION_LOST = '接続が切れました。ゴールの結果は受け取れません。';
/** An action can be missing from the graph for a moment, and its last result can still be on the way. */
const GONE_MS = 3000;

const clock = () => new Date().toLocaleTimeString('ja-JP', { hour12: false });
const show = (value: unknown) => JSON.stringify(value, null, 2);

/**
 * Sends a goal to any action in the graph and shows the three things an action gives back:
 * feedback while it works, a result at the end, and the chance to cancel in between.
 */
export function ActionPanel({ client, connected, actions }: ActionPanelProps) {
  const [action, setAction] = useState('');
  const [goalText, setGoalText] = useState('{}');
  const [phase, setPhase] = useState<Phase>('idle');
  const [feedback, setFeedback] = useState<unknown>(null);
  const [feedbackCount, setFeedbackCount] = useState(0);
  const [result, setResult] = useState<unknown>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [log, setLog] = useState<string[]>([]);
  // The goal whose answers are shown; answers of an older or abandoned goal are dropped.
  const current = useRef<ActionGoal<unknown> | null>(null);

  const actionType = actions.find((a) => a.name === action)?.type ?? '';
  const parsed = parseMessageJson(goalText);
  const busy = phase === 'running' || phase === 'canceling';
  const canSend = connected && actionType !== '' && parsed.ok && !busy;

  // Without a connection the answer cannot arrive: stop waiting for it.
  useEffect(() => {
    if (connected || current.current === null) return;
    current.current = null;
    setPhase('failed');
    setFailure(CONNECTION_LOST);
  }, [connected]);

  // Nor does it when whatever was to carry out the goal is gone.
  const isGone = busy && actionType === '';
  useEffect(() => {
    if (!isGone) return;
    const timer = setTimeout(() => {
      current.current = null;
      const error = `${action} がなくなりました。ゴールの結果は受け取れません。`;
      setPhase('failed');
      setFailure(error);
      setLog((prev) => appendLog(prev, `${clock()} ${action} → 失敗: ${error}`));
    }, GONE_MS);
    return () => clearTimeout(timer);
  }, [isGone, action]);

  const onPick = (name: string) => {
    setAction(name);
    const type = actions.find((a) => a.name === name)?.type ?? '';
    setGoalText(formatMessage(exampleGoal(type)));
  };

  const send = async () => {
    if (!canSend || !parsed.ok) return;
    setPhase('running');
    setFeedback(null);
    setFeedbackCount(0);
    setResult(null);
    setFailure(null);
    const goal: ActionGoal<unknown> = client.sendActionGoal<unknown, unknown>(action, actionType, parsed.message, (values) => {
      if (current.current !== goal) return;
      setFeedback(values);
      setFeedbackCount((n) => n + 1);
    });
    current.current = goal;
    try {
      const outcome = await goal.outcome;
      if (current.current !== goal) return;
      setPhase(outcome.status);
      setResult(outcome.result);
      setLog((prev) => appendLog(prev, `${clock()} ${action} → ${LOG_LABELS[outcome.status]}`));
    } catch (e) {
      if (current.current !== goal) return;
      // The client may give up on the goal before the panel hears the connection is gone.
      const error = e instanceof ActionConnectionLostError ? CONNECTION_LOST : errorMessage(e);
      setPhase('failed');
      setFailure(error);
      setLog((prev) => appendLog(prev, `${clock()} ${action} → 失敗: ${error}`));
    }
    current.current = null;
  };

  const cancel = () => {
    current.current?.cancel();
    setPhase('canceling');
  };

  const error = action !== '' && !parsed.ok ? parsed.error : failure;

  return (
    <div className="injector action-panel">
      <div className="injector-target">
        <label>
          アクション
          <select aria-label="アクション" value={action} disabled={busy} onChange={(e) => onPick(e.target.value)}>
            <option value="">選択してください</option>
            {actions.map((a) => (
              <option key={a.name} value={a.name}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
        {actionType && <code className="service-type">{actionType}</code>}
        <span className={`action-status ${phase}`} data-testid="action-status">
          {PHASE_LABELS[phase]}
        </span>
      </div>
      {actions.length === 0 && (
        <p className="console-notice">
          いまのグラフにアクションはありません。Emulator でサーボを追加すると、/servos/&lt;名前&gt;/move が現れます。
        </p>
      )}

      <div className="injector-body">
        <div className="injector-message">
          <label className="json-editor">
            ゴール (JSON)
            <textarea
              aria-label="ゴール (JSON)"
              value={goalText}
              spellCheck={false}
              disabled={action === '' || busy}
              onChange={(e) => setGoalText(e.target.value)}
            />
          </label>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <div className="injector-actions">
            {busy ? (
              <button type="button" disabled={phase === 'canceling'} onClick={cancel}>
                キャンセル
              </button>
            ) : (
              <button type="button" className="primary" disabled={!canSend} onClick={send}>
                ゴールを送る
              </button>
            )}
          </div>
          <ol className="injector-log" aria-label="アクションのログ">
            {log.map((entry, i) => (
              <li key={`${log.length - i}`}>{entry}</li>
            ))}
          </ol>
        </div>
        <div className="injector-message action-answers">
          <span className="action-caption">フィードバック {feedbackCount} 件</span>
          <pre className="payload service-response" aria-label="フィードバック">
            {feedback === null ? '途中経過はここに表示されます' : show(feedback)}
          </pre>
          <span className="action-caption">結果</span>
          <pre className="payload service-response" aria-label="結果">
            {result === null ? '結果はここに表示されます' : show(result)}
          </pre>
        </div>
      </div>
    </div>
  );
}
