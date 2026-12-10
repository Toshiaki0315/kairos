import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { NodeRunnerApi } from '../../electron/ipc';
import { CodeEditor } from './CodeEditor';
import { appendOutput, describeOutcome } from './console';
import {
  MAX_SCRIPTS,
  SCRIPTS_STORAGE_KEY,
  addScript,
  nameProblem,
  parseScripts,
  removeScript,
  serializeScripts,
  updateScript,
  type NodeScript,
} from './nodeScripts';
import { NODE_TEMPLATES, templateById } from './nodeTemplates';

export interface NodeEditorPanelProps {
  /** Runs nodes in the ROS 2 container; missing when the page is not inside the KaiRos app. */
  api: NodeRunnerApi | undefined;
  connected: boolean;
}

/** What a script is doing right now; not saved. */
interface Run {
  output: string;
  running: boolean;
  stopRequested: boolean;
}
const IDLE: Run = { output: '', running: false, stopRequested: false };

const endLine = (text: string) => (text === '' || text.endsWith('\n') ? text : `${text}\n`);

function loadScripts(): NodeScript[] {
  try {
    return parseScripts(localStorage.getItem(SCRIPTS_STORAGE_KEY));
  } catch {
    return parseScripts(null);
  }
}

/**
 * An editor for Python nodes of the learner's own. The nodes run in the ROS 2 container next to
 * the other nodes, so they appear in the graph and can talk to the devices over topics. Several
 * can run at once; what was written is kept between sessions.
 */
export function NodeEditorPanel({ api, connected }: NodeEditorPanelProps) {
  const [scripts, setScripts] = useState(loadScripts);
  const [selectedId, setSelectedId] = useState(() => scripts[0].id);
  const [runs, setRuns] = useState<Record<string, Run>>({});
  // A name being typed that the script cannot take yet (invalid, or another script has it).
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  const [templateId, setTemplateId] = useState(NODE_TEMPLATES[0].id);
  // Which script each running node belongs to: its output arrives by node name.
  const runningNames = useRef(new Map<string, string>());
  const stopRequested = useRef(new Set<string>());
  const outputElement = useRef<HTMLPreElement>(null);
  const followOutput = useRef(true);

  const selected = scripts.find((s) => s.id === selectedId) ?? scripts[0];
  const run = runs[selected.id] ?? IDLE;
  const template = templateById(templateId);

  const patchRun = (id: string, change: (run: Run) => Run) =>
    setRuns((prev) => ({ ...prev, [id]: change(prev[id] ?? IDLE) }));

  useEffect(() => {
    try {
      localStorage.setItem(SCRIPTS_STORAGE_KEY, serializeScripts(scripts));
    } catch {
      // Storage may be full or unavailable; the scripts then last for this session only.
    }
  }, [scripts]);

  useEffect(() => {
    if (!api) return;
    const names = runningNames.current;
    const unsubscribe = api.onOutput((nodeName, chunk) => {
      const id = names.get(nodeName);
      if (id !== undefined) patchRun(id, (r) => ({ ...r, output: appendOutput(r.output, chunk) }));
    });
    return () => {
      unsubscribe();
      // Nothing could stop the nodes once this panel is gone.
      for (const nodeName of names.keys()) void api.stop(nodeName);
    };
  }, [api]);

  // Keep the newest output in view, unless the reader has scrolled up to look at something.
  useEffect(() => {
    const element = outputElement.current;
    if (element && followOutput.current) element.scrollTop = element.scrollHeight;
  }, [run.output, selected.id]);

  const shownName = nameDraft ?? selected.name;
  const problem = nameProblem(scripts, selected.id, shownName);
  const canRun = api !== undefined && connected && !run.running && problem === null && selected.code.trim() !== '';

  const select = (id: string) => {
    setSelectedId(id);
    setNameDraft(null);
    setConfirmingRemove(false);
    followOutput.current = true;
  };

  const rename = (next: string) => {
    if (nameProblem(scripts, selected.id, next) === null) {
      setScripts((prev) => updateScript(prev, selected.id, { name: next }));
      setNameDraft(null);
    } else {
      setNameDraft(next);
    }
  };

  const add = () => {
    const next = addScript(scripts, template);
    if (next.length === scripts.length) return;
    setScripts(next);
    select(next[next.length - 1].id);
  };

  const remove = () => {
    if (!confirmingRemove) {
      setConfirmingRemove(true);
      return;
    }
    const next = removeScript(scripts, selected.id);
    setScripts(next);
    select(next[0].id);
  };

  const start = async (event: FormEvent) => {
    event.preventDefault();
    if (!canRun || !api) return;
    const { id, name, code } = selected;
    runningNames.current.set(name, id);
    stopRequested.current.delete(id);
    followOutput.current = true;
    setConfirmingRemove(false);
    patchRun(id, (r) => ({
      output: appendOutput(endLine(r.output), `[${name} を起動しました]\n`),
      running: true,
      stopRequested: false,
    }));

    const outcome = await api.run(name, code);

    runningNames.current.delete(name);
    const note = describeOutcome(outcome, stopRequested.current.has(id)) ?? `[${name} が終了しました]`;
    patchRun(id, (r) => ({ output: appendOutput(endLine(r.output), `${note}\n`), running: false, stopRequested: false }));
  };

  const stop = () => {
    stopRequested.current.add(selected.id);
    patchRun(selected.id, (r) => ({ ...r, stopRequested: true }));
    void api?.stop(selected.name);
  };

  const onScroll = () => {
    const element = outputElement.current;
    if (element) followOutput.current = element.scrollHeight - element.scrollTop - element.clientHeight < 8;
  };

  return (
    <form className="node-editor" onSubmit={start}>
      <div className="node-editor-scripts">
        <ul className="node-editor-list" aria-label="ノード一覧">
          {scripts.map((s) => {
            const isRunning = runs[s.id]?.running ?? false;
            return (
              <li key={s.id}>
                <button
                  type="button"
                  className={isRunning ? 'running' : undefined}
                  aria-pressed={s.id === selected.id}
                  aria-label={isRunning ? `${s.name}（実行中）` : s.name}
                  onClick={() => select(s.id)}
                >
                  {isRunning && <span className="node-editor-running">●</span>}
                  {s.name}
                </button>
              </li>
            );
          })}
        </ul>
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
        <button type="button" disabled={scripts.length >= MAX_SCRIPTS} onClick={add}>
          ひな形から追加
        </button>
      </div>
      <p className="node-editor-about">{template.description}</p>
      <div className="node-editor-bar">
        <label>
          名前
          <input
            aria-label="ノードの名前"
            value={shownName}
            spellCheck={false}
            autoComplete="off"
            disabled={run.running}
            onChange={(e) => rename(e.target.value)}
          />
        </label>
        {run.running ? (
          <button type="button" onClick={stop}>
            {run.stopRequested ? '強制停止' : '停止'}
          </button>
        ) : (
          <button type="submit" className="primary" disabled={!canRun}>
            実行
          </button>
        )}
        <button type="button" onClick={() => patchRun(selected.id, (r) => ({ ...r, output: '' }))}>
          出力をクリア
        </button>
        <button
          type="button"
          className={confirmingRemove ? 'danger' : undefined}
          disabled={run.running || scripts.length <= 1}
          onClick={remove}
        >
          {confirmingRemove ? '本当に削除' : '削除'}
        </button>
        {problem && <span className="node-editor-problem">{problem}</span>}
      </div>
      {!api ? (
        <p className="console-notice">ノードの実行は KaiRos アプリの中でだけ使えます。</p>
      ) : (
        !connected && <p className="console-notice">ROS 2 を起動すると、書いたノードをコンテナの中で実行できます。</p>
      )}
      <div className="node-editor-body">
        <CodeEditor
          key={selected.id}
          label="コード"
          value={selected.code}
          onChange={(next) => setScripts((prev) => updateScript(prev, selected.id, { code: next }))}
          readOnly={run.running}
        />
        <pre
          className="payload console-output node-editor-output"
          role="log"
          aria-label="ノードの出力"
          ref={outputElement}
          onScroll={onScroll}
        >
          {run.output}
        </pre>
      </div>
    </form>
  );
}
