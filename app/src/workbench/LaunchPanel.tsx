import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
  LAUNCH_TAIL_LINES,
  type IpcResult,
  type LaunchApi,
  type LaunchFileResult,
  type LaunchLinesResult,
} from '../../electron/ipc';
import { CodeEditor } from './CodeEditor';
import {
  appendChunk,
  emptyLog,
  filterEntries,
  launchProcesses,
  mergeLifecycle,
  type LaunchLogState,
  type LaunchProcess,
  type LogLevel,
} from './launchLog';

export interface LaunchPanelProps {
  /** Reads what `ros2 launch` runs and says; missing when the page is not inside the KaiRos app. */
  api: LaunchApi | undefined;
  connected: boolean;
}

/**
 * What one connection to the stack has read. Each connection is a generation: the first answer
 * of a new one replaces what the last one read, so the log of a stack that went away stays on
 * screen until the stack is back.
 */
interface State {
  generation: number;
  file: LaunchFileResult | null;
  /** launch's own lines from the whole log, read once per connection. */
  history: readonly string[];
  historyError: string | null;
  /** launch's own lines that arrived while following. */
  followed: readonly string[];
  log: LaunchLogState;
  followError: string | null;
}

type Action = { generation: number } & (
  | { type: 'file'; result: LaunchFileResult }
  | { type: 'history'; result: LaunchLinesResult }
  | { type: 'follow'; result: IpcResult }
  | { type: 'chunk'; chunk: string }
);

const initial: State = {
  generation: 0,
  file: null,
  history: [],
  historyError: null,
  followed: [],
  log: emptyLog,
  followError: null,
};

function reduce(previous: State, action: Action): State {
  if (action.generation < previous.generation) return previous;
  const state = action.generation > previous.generation ? { ...initial, file: previous.file, generation: action.generation } : previous;
  switch (action.type) {
    case 'file':
      return { ...state, file: action.result };
    case 'history':
      return action.result.ok
        ? { ...state, history: action.result.lines, historyError: null }
        : { ...state, history: [], historyError: action.result.error };
    case 'follow':
      return { ...state, followError: action.result.ok ? null : action.result.error };
    case 'chunk': {
      const log = appendChunk(state.log, action.chunk, LAUNCH_TAIL_LINES);
      return { ...state, log, followed: mergeLifecycle(state.followed, log.newLines) };
    }
  }
}

const pad = (n: number, width = 2) => String(n).padStart(width, '0');

/** Local time of day, to the second or the millisecond. */
function timeOfDay(iso: string | null, millis = false): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const base = `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
  return millis ? `${base}.${pad(date.getMilliseconds(), 3)}` : base;
}

function describeState(process: LaunchProcess): string {
  if (process.state === 'running') return '動作中';
  if (process.state === 'finished') return '終了';
  return `異常終了（終了コード ${process.exitCode}）`;
}

const LEVEL_OPTIONS: { value: LogLevel | ''; label: string }[] = [
  { value: '', label: 'すべて' },
  { value: 'INFO', label: 'INFO 以上' },
  { value: 'WARN', label: 'WARN 以上' },
  { value: 'ERROR', label: 'ERROR 以上' },
];

/**
 * The launch tab: the processes `ros2 launch` started (and how they ended), the launch file it
 * runs, and what it and its processes print, so learners can follow one line of the launch
 * file to a process and to what that process logs.
 */
export function LaunchPanel({ api, connected }: LaunchPanelProps) {
  const [state, dispatch] = useReducer(reduce, initial);
  const generations = useRef(0);
  const [processFilter, setProcessFilter] = useState('');
  const [minLevel, setMinLevel] = useState<LogLevel | ''>('');
  const [stickToEnd, setStickToEnd] = useState(true);
  const outputElement = useRef<HTMLOListElement>(null);

  useEffect(() => {
    if (!api || !connected) return;
    const generation = ++generations.current;
    let cancelled = false;
    const send = (action: Action) => {
      if (!cancelled) dispatch(action);
    };
    // Listen first: follow() starts sending at once.
    const unsubscribe = api.onOutput((chunk) => send({ type: 'chunk', generation, chunk }));
    void api.readFile().then((result) => send({ type: 'file', generation, result }));
    void api.lifecycle().then((result) => send({ type: 'history', generation, result }));
    void api.follow().then((result) => send({ type: 'follow', generation, result }));
    return () => {
      cancelled = true;
      unsubscribe();
      void api.unfollow();
    };
  }, [api, connected]);

  const { launchedAt, processes } = useMemo(
    () => launchProcesses(mergeLifecycle(state.history, state.followed)),
    [state.history, state.followed],
  );
  const processNames = useMemo(() => {
    const names = new Set(processes.map((p) => p.name));
    for (const entry of state.log.entries) if (entry.process) names.add(entry.process);
    return [...names].sort();
  }, [processes, state.log.entries]);
  const shown = useMemo(
    () => filterEntries(state.log.entries, { process: processFilter || null, minLevel: minLevel || null }),
    [state.log.entries, processFilter, minLevel],
  );

  useEffect(() => {
    const element = outputElement.current;
    if (element && stickToEnd) element.scrollTop = element.scrollHeight;
  }, [shown, stickToEnd]);

  if (!api) return <p className="console-notice">launch の表示は KaiRos アプリの中でだけ使えます。</p>;

  const file = state.file;
  return (
    <div className="launch-panel">
      {!connected && (
        <p className="console-notice">ROS 2 を起動すると、ros2 launch が起動したプロセスと、その出力を表示します。</p>
      )}
      <section className="launch-processes" aria-labelledby="launch-processes-title">
        <h3 id="launch-processes-title">
          起動したプロセス
          {launchedAt && <span className="launch-note">launch 開始 {timeOfDay(launchedAt)}</span>}
        </h3>
        {state.historyError && <p className="error">プロセスの記録を読めませんでした: {state.historyError}</p>}
        <table aria-label="起動したプロセス">
          <thead>
            <tr>
              <th>プロセス</th>
              <th>pid</th>
              <th>状態</th>
              <th>起動</th>
              <th>終了</th>
            </tr>
          </thead>
          <tbody>
            {processes.map((process) => (
              <tr key={process.name} className={`launch-process ${process.state}`}>
                <td>{process.name}</td>
                <td>{process.pid}</td>
                <td>{describeState(process)}</td>
                <td>{timeOfDay(process.startedAt)}</td>
                <td>{timeOfDay(process.endedAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="launch-file" aria-labelledby="launch-file-title">
        <h3 id="launch-file-title">launch ファイル</h3>
        {file && !file.ok && <p className="error">launch ファイルを読めませんでした: {file.error}</p>}
        {file?.ok && (
          <>
            <p className="launch-note">
              <code>{file.command}</code> が読むファイル: <code>{file.path}</code>
            </p>
            <CodeEditor label="launch ファイルの中身" value={file.text} onChange={() => {}} readOnly />
          </>
        )}
      </section>

      <section className="launch-output" aria-labelledby="launch-output-title">
        <h3 id="launch-output-title">launch の出力</h3>
        <div className="launch-filters">
          <label>
            プロセス
            <select value={processFilter} onChange={(e) => setProcessFilter(e.target.value)}>
              <option value="">すべて</option>
              {processNames.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label>
            レベル
            <select value={minLevel} onChange={(e) => setMinLevel(e.target.value as LogLevel | '')}>
              {LEVEL_OPTIONS.map(({ value, label }) => (
                <option key={label} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            <input type="checkbox" checked={stickToEnd} onChange={(e) => setStickToEnd(e.target.checked)} />
            最新を追う
          </label>
          <span className="launch-note">
            {shown.length} / {state.log.entries.length} 行（直近 {LAUNCH_TAIL_LINES} 行まで）
          </span>
        </div>
        {state.followError && <p className="error">launch の出力を読めませんでした: {state.followError}</p>}
        <ol className="payload launch-log" role="log" aria-label="launch の出力" ref={outputElement}>
          {shown.map((entry) => (
            <li key={entry.id} className={`launch-line ${entry.level ?? 'plain'}${entry.fromLaunch ? ' from-launch' : ''}`}>
              <span className="launch-time">{timeOfDay(entry.time, true)}</span>{' '}
              {entry.process && <span className="launch-process-name">[{entry.process}]</span>}{' '}
              {entry.level && <span className="launch-level">{entry.level}</span>}{' '}
              {entry.logger && <span className="launch-logger">{entry.logger}:</span>} {entry.message}
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
