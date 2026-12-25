import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { NodeFileApi } from '../../electron/ipc';
import { errorMessage } from '../emulator/errors';
import { CodeEditor } from './CodeEditor';
import { addFile, addScript, canRunCode, codeMark, lengthProblem, MAX_SCRIPTS, nameProblem, removeScript, updateScript } from './nodeScripts';
import { NODE_TEMPLATES, templateById } from './nodeTemplates';
import { IDLE, type NodeScripts } from './useNodeScripts';

export interface NodeEditorPanelProps {
  /** The nodes written here and what they are doing; trials use them too. */
  nodes: NodeScripts;
  connected: boolean;
  /** Saves and reads Python files; without it there are no buttons for that. */
  files?: NodeFileApi;
}

const LIMIT = `ノードは ${MAX_SCRIPTS} 個までです。足すには、どれかを削除してください。`;

/** What became of a file. */
interface FileNote {
  text: string;
  failed: boolean;
}

const fileName = (path: string) => path.split(/[\\/]/).pop() ?? path;

/**
 * An editor for Python nodes of the learner's own. The nodes run in the ROS 2 container next to
 * the other nodes, so they appear in the graph and can talk to the devices over topics. Several
 * can run at once; what was written is kept between sessions.
 */
export function NodeEditorPanel({ nodes, connected, files }: NodeEditorPanelProps) {
  const { scripts, runs, change } = nodes;
  const [selectedId, setSelectedId] = useState(() => scripts[0].id);
  // A name being typed that the script cannot take yet (invalid, or another script has it).
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  const [templateId, setTemplateId] = useState(NODE_TEMPLATES[0].id);
  const [fileNote, setFileNote] = useState<FileNote | null>(null);
  const [isPicking, setIsPicking] = useState(false);
  // As they are when a file was picked, not as they were when the dialog opened.
  const latestScripts = useRef(scripts);
  useEffect(() => {
    latestScripts.current = scripts;
  }, [scripts]);
  const outputElement = useRef<HTMLPreElement>(null);
  const followOutput = useRef(true);

  const selected = scripts.find((s) => s.id === selectedId) ?? scripts[0];
  const run = runs[selected.id] ?? IDLE;
  const template = templateById(templateId);

  const isClaimed = nodes.claimedId === selected.id;
  const isFull = scripts.length >= MAX_SCRIPTS;
  const isLocked = run.running || isClaimed;

  // Keep the newest output in view, unless the reader has scrolled up to look at something.
  useEffect(() => {
    const element = outputElement.current;
    if (element && followOutput.current) element.scrollTop = element.scrollHeight;
  }, [run.output, selected.id]);

  const shownName = nameDraft ?? selected.name;
  const problem = nameProblem(scripts, selected.id, shownName);
  const canRun = nodes.isAvailable && connected && !isLocked && problem === null && canRunCode(selected.code);
  const tooLong = lengthProblem(selected.code);

  const select = (id: string) => {
    setSelectedId(id);
    setNameDraft(null);
    setConfirmingRemove(false);
    setFileNote(null);
    followOutput.current = true;
  };

  const rename = (next: string) => {
    if (nameProblem(scripts, selected.id, next) === null) {
      change((prev) => updateScript(prev, selected.id, { name: next }));
      setNameDraft(null);
    } else {
      setNameDraft(next);
    }
  };

  const add = () => {
    const next = addScript(scripts, template);
    if (next.length === scripts.length) return;
    change(() => next);
    select(next[next.length - 1].id);
  };

  /** Shows why `task` failed as `what`; a dialog that was canceled needs no word. */
  const withFile = async (what: string, task: () => Promise<{ ok: boolean; error?: string }>) => {
    setFileNote(null);
    setIsPicking(true);
    try {
      const result = await task();
      if (!result.ok && result.error !== undefined) setFileNote({ text: `${what}: ${result.error}`, failed: true });
    } catch (e) {
      setFileNote({ text: `${what}: ${errorMessage(e)}`, failed: true });
    }
    setIsPicking(false);
  };

  const saveFile = (to: NodeFileApi) =>
    withFile('保存できません', async () => {
      const result = await to.save(selected.name, selected.code);
      if (result.ok) setFileNote({ text: `保存しました: ${fileName(result.path)}`, failed: false });
      return result;
    });

  const openFile = (from: NodeFileApi) =>
    withFile('追加できません', async () => {
      const result = await from.open();
      if (!result.ok) return result;
      const next = addFile(latestScripts.current, result.path, result.text);
      if (next.length === latestScripts.current.length) return { ok: false, error: LIMIT };
      const added = next[next.length - 1];
      change(() => next);
      select(added.id);
      const file = fileName(result.path);
      const as = file === `${added.name}.py` ? '' : ` ${added.name} として`;
      setFileNote({ text: `${file} を${as}追加しました。ほかの人が書いたコードは、中身を確かめてから実行してください。`, failed: false });
      return result;
    });

  const remove = () => {
    if (!confirmingRemove) {
      setConfirmingRemove(true);
      return;
    }
    const next = removeScript(scripts, selected.id);
    change(() => next);
    select(next[0].id);
  };

  const start = (event: FormEvent) => {
    event.preventDefault();
    if (!canRun) return;
    followOutput.current = true;
    setConfirmingRemove(false);
    nodes.start(selected);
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
        <button type="button" disabled={isFull} onClick={add}>
          ひな形から追加
        </button>
        {files && (
          <button type="button" disabled={isFull || isPicking} onClick={() => void openFile(files)}>
            ファイルから追加
          </button>
        )}
      </div>
      <p className="node-editor-about">{isFull ? LIMIT : template.description}</p>
      <div className="node-editor-bar">
        <label>
          名前
          <input
            aria-label="ノードの名前"
            value={shownName}
            spellCheck={false}
            autoComplete="off"
            disabled={isLocked}
            onChange={(e) => rename(e.target.value)}
          />
        </label>
        {run.running ? (
          <button type="button" disabled={isClaimed} onClick={() => nodes.stop(selected)}>
            {run.stopRequested ? '強制停止' : '停止'}
          </button>
        ) : (
          <button type="submit" className="primary" disabled={!canRun}>
            実行
          </button>
        )}
        <button type="button" onClick={() => nodes.clearOutput(selected.id)}>
          出力をクリア
        </button>
        {files && (
          <button type="button" disabled={isPicking} onClick={() => void saveFile(files)}>
            ファイルに保存
          </button>
        )}
        <button
          type="button"
          className={confirmingRemove ? 'danger' : undefined}
          disabled={isLocked || scripts.length <= 1}
          onClick={remove}
        >
          {confirmingRemove ? '本当に削除' : '削除'}
        </button>
        <span title="コードが違えば、この印も変わる。繰り返し試験の結果に、どのコードのものかを残す">コード {codeMark(selected.code)}</span>
        {problem && <span className="node-editor-problem">{problem}</span>}
        {tooLong && <span className="node-editor-problem">{tooLong}</span>}
      </div>
      {!nodes.isSaved && (
        <p role="alert" className="error-message">
          書いたノードを、次に開いたときのために残せませんでした。アプリを閉じると消えるので、ファイルに保存してください。
        </p>
      )}
      {fileNote && (
        <p role={fileNote.failed ? 'alert' : undefined} className={fileNote.failed ? 'error-message' : 'console-notice'}>
          {fileNote.text}
        </p>
      )}
      {isClaimed && <p className="console-notice">繰り返し試験で使っています。終わるまで、動かしたり変えたりできません。</p>}
      {!nodes.isAvailable ? (
        <p className="console-notice">ノードの実行は KaiRos アプリの中でだけ使えます。</p>
      ) : (
        !connected && <p className="console-notice">ROS 2 を起動すると、書いたノードをコンテナの中で実行できます。</p>
      )}
      <div className="node-editor-body">
        <CodeEditor
          key={selected.id}
          label="コード"
          value={selected.code}
          onChange={(next) => change((prev) => updateScript(prev, selected.id, { code: next }))}
          readOnly={isLocked}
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
