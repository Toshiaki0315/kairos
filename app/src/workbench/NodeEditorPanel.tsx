import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { NodeRunnerApi } from '../../electron/ipc';
import { CodeEditor } from './CodeEditor';
import { appendOutput, describeOutcome } from './console';
import { DEFAULT_NODE_NAME, NODE_NAME_PATTERN, NODE_TEMPLATES, STARTER_CODE, templateById } from './nodeTemplates';

export interface NodeEditorPanelProps {
  /** Runs the node in the ROS 2 container; missing when the page is not inside the KaiRos app. */
  api: NodeRunnerApi | undefined;
  connected: boolean;
}

const endLine = (text: string) => (text === '' || text.endsWith('\n') ? text : `${text}\n`);

/**
 * An editor for a Python node of the learner's own. The code runs in the ROS 2 container next
 * to the other nodes, so it appears in the graph and can talk to the devices over topics.
 */
export function NodeEditorPanel({ api, connected }: NodeEditorPanelProps) {
  const [name, setName] = useState(DEFAULT_NODE_NAME);
  const [code, setCode] = useState(STARTER_CODE);
  const [templateId, setTemplateId] = useState(NODE_TEMPLATES[0].id);
  const template = templateById(templateId);
  const [output, setOutput] = useState('');
  const [running, setRunning] = useState(false);
  const [stopRequested, setStopRequested] = useState(false);
  const runningRef = useRef(false);
  const stopRequestedRef = useRef(false);
  const outputElement = useRef<HTMLPreElement>(null);
  const followOutput = useRef(true);

  useEffect(() => {
    if (!api) return;
    const unsubscribe = api.onOutput((chunk) => setOutput((prev) => appendOutput(prev, chunk)));
    return () => {
      unsubscribe();
      // Nothing could stop the node once this panel is gone.
      if (runningRef.current) void api.stop();
    };
  }, [api]);

  // Keep the newest output in view, unless the reader has scrolled up to look at something.
  useEffect(() => {
    const element = outputElement.current;
    if (element && followOutput.current) element.scrollTop = element.scrollHeight;
  }, [output]);

  const nameValid = NODE_NAME_PATTERN.test(name);
  const canRun = api !== undefined && connected && !running && nameValid && code.trim() !== '';

  const run = async (event: FormEvent) => {
    event.preventDefault();
    if (!canRun || !api) return;
    setOutput((prev) => appendOutput(endLine(prev), `[${name} を起動しました]\n`));
    followOutput.current = true;
    runningRef.current = true;
    stopRequestedRef.current = false;
    setRunning(true);
    setStopRequested(false);

    const outcome = await api.run(name, code);

    runningRef.current = false;
    setRunning(false);
    const note = describeOutcome(outcome, stopRequestedRef.current) ?? `[${name} が終了しました]`;
    setOutput((prev) => appendOutput(endLine(prev), `${note}\n`));
  };

  // Loading is its own step, so choosing in the list never throws away what was written.
  const loadTemplate = () => {
    setName(template.name);
    setCode(template.code);
  };

  const stop = () => {
    stopRequestedRef.current = true;
    setStopRequested(true);
    void api?.stop();
  };

  const onScroll = () => {
    const element = outputElement.current;
    if (element) followOutput.current = element.scrollHeight - element.scrollTop - element.clientHeight < 8;
  };

  return (
    <form className="node-editor" onSubmit={run}>
      <div className="node-editor-bar">
        <label>
          名前
          <input
            aria-label="ノードの名前"
            value={name}
            spellCheck={false}
            autoComplete="off"
            disabled={running}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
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
          出力をクリア
        </button>
        <label className="node-editor-templates">
          ひな形
          <select aria-label="ひな形" value={templateId} onChange={(e) => setTemplateId(e.target.value)}>
            {NODE_TEMPLATES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
        <button type="button" disabled={running} onClick={loadTemplate}>
          読み込む
        </button>
        {!nameValid && (
          <span className="node-editor-problem">名前は小文字で始め、小文字・数字・_ だけを使います（40 文字まで）</span>
        )}
      </div>
      {!api ? (
        <p className="console-notice">ノードの実行は KaiRos アプリの中でだけ使えます。</p>
      ) : (
        !connected && <p className="console-notice">ROS 2 を起動すると、書いたノードをコンテナの中で実行できます。</p>
      )}
      <p className="node-editor-about">{template.description}</p>
      <div className="node-editor-body">
        <CodeEditor label="コード" value={code} onChange={setCode} readOnly={running} />
        <pre
          className="payload console-output node-editor-output"
          role="log"
          aria-label="ノードの出力"
          ref={outputElement}
          onScroll={onScroll}
        >
          {output}
        </pre>
      </div>
    </form>
  );
}
