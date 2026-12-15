import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import type { ConsoleApi, ConsoleOutcome } from '../../electron/ipc';
import { errorMessage } from '../emulator/errors';
import { EXAMPLE_COMMANDS, appendOutput, describeOutcome, pushHistory } from './console';

export interface ConsolePanelProps {
  /** Runs commands in the ROS 2 container; missing when the page is not inside the KaiRos app. */
  api: ConsoleApi | undefined;
  connected: boolean;
}

const endLine = (text: string) => (text === '' || text.endsWith('\n') ? text : `${text}\n`);

/**
 * A one-line command prompt for the ROS 2 container, so learners can try the ros2 command-line
 * tools next to the graph. Each command runs on its own: there is no shell session to keep
 * a directory or variables between commands.
 */
export function ConsolePanel({ api, connected }: ConsolePanelProps) {
  const [commandLine, setCommandLine] = useState('');
  const [output, setOutput] = useState('');
  const [running, setRunning] = useState(false);
  const [stopRequested, setStopRequested] = useState(false);
  const [history, setHistory] = useState<string[]>([]);
  // Position in the history while browsing it with the arrow keys; null while typing a new command.
  const [recalled, setRecalled] = useState<number | null>(null);
  const draft = useRef('');
  const runningRef = useRef(false);
  const stopRequestedRef = useRef(false);
  const outputElement = useRef<HTMLPreElement>(null);
  const followOutput = useRef(true);

  useEffect(() => {
    if (!api) return;
    const unsubscribe = api.onOutput((chunk) => setOutput((prev) => appendOutput(prev, chunk)));
    return () => {
      unsubscribe();
      // Nothing could stop the command once this panel is gone.
      if (runningRef.current) void api.stop();
    };
  }, [api]);

  // Keep the newest output in view, unless the reader has scrolled up to look at something.
  useEffect(() => {
    const element = outputElement.current;
    if (element && followOutput.current) element.scrollTop = element.scrollHeight;
  }, [output]);

  const trimmed = commandLine.trim();
  const canRun = api !== undefined && connected && !running && trimmed !== '';

  const run = async (event: FormEvent) => {
    event.preventDefault();
    if (!canRun || !api) return;
    setOutput((prev) => appendOutput(endLine(prev), `$ ${trimmed}\n`));
    setHistory((prev) => pushHistory(prev, trimmed));
    setRecalled(null);
    setCommandLine('');
    followOutput.current = true;
    runningRef.current = true;
    stopRequestedRef.current = false;
    setRunning(true);
    setStopRequested(false);

    // The request itself can fail (the main process refuses it, say); that ends the command too.
    const outcome = await api.run(trimmed).catch((e: unknown): ConsoleOutcome => ({ ok: false, error: errorMessage(e) }));

    runningRef.current = false;
    setRunning(false);
    const note = describeOutcome(outcome, stopRequestedRef.current);
    if (note) setOutput((prev) => appendOutput(endLine(prev), `${note}\n`));
  };

  const stop = () => {
    stopRequestedRef.current = true;
    setStopRequested(true);
    void api?.stop();
  };

  const recall = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    if (history.length === 0) return;
    event.preventDefault();
    if (event.key === 'ArrowUp') {
      if (recalled === null) draft.current = commandLine;
      const next = Math.max(0, (recalled ?? history.length) - 1);
      setRecalled(next);
      setCommandLine(history[next]);
    } else if (recalled !== null) {
      const next = recalled + 1;
      setRecalled(next < history.length ? next : null);
      setCommandLine(next < history.length ? history[next] : draft.current);
    }
  };

  const onScroll = () => {
    const element = outputElement.current;
    if (element) followOutput.current = element.scrollHeight - element.scrollTop - element.clientHeight < 8;
  };

  return (
    <div className="console-panel">
      <form className="console-prompt" onSubmit={run}>
        <span aria-hidden="true">$</span>
        <input
          aria-label="コマンド"
          list="console-examples"
          value={commandLine}
          placeholder="ros2 topic list"
          spellCheck={false}
          autoComplete="off"
          disabled={!api || running}
          onChange={(e) => {
            setCommandLine(e.target.value);
            setRecalled(null);
          }}
          onKeyDown={recall}
        />
        <datalist id="console-examples">
          {EXAMPLE_COMMANDS.map((example) => (
            <option key={example} value={example} />
          ))}
        </datalist>
        {running ? (
          <button type="button" onClick={stop}>
            {stopRequested ? '強制停止' : '停止'}
          </button>
        ) : (
          <button type="submit" className="primary" disabled={!canRun}>
            実行
          </button>
        )}
        <button type="button" onClick={() => setOutput('')}>
          クリア
        </button>
      </form>
      {!api ? (
        <p className="console-notice">コンソールは KaiRos アプリの中でだけ使えます。</p>
      ) : (
        !connected && <p className="console-notice">ROS 2 を起動すると、コンテナの中でコマンドを実行できます。</p>
      )}
      <pre className="payload console-output" role="log" aria-label="出力" ref={outputElement} onScroll={onScroll}>
        {output}
      </pre>
    </div>
  );
}
