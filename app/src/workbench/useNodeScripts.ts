import { useEffect, useRef, useState } from 'react';
import type { ConsoleOutcome, NodeRunnerApi } from '../../electron/ipc';
import { errorMessage } from '../emulator/errors';
import { appendOutput, describeOutcome } from './console';
import { canRunCode, codeMark, parseScripts, SCRIPTS_STORAGE_KEY, serializeScripts, type NodeScript } from './nodeScripts';
import type { NodeEnd, TrialNode } from './TrialRunner';

/** What a script is doing right now; not saved. */
export interface ScriptRun {
  output: string;
  running: boolean;
  stopRequested: boolean;
}
export const IDLE: ScriptRun = { output: '', running: false, stopRequested: false };

/** A node that a trial starts and stops; nobody else does until it is released. */
export interface ClaimedNode extends TrialNode {
  release: () => void;
}

export interface NodeScripts {
  /** Whether nodes can be run at all: only inside the KaiRos app. */
  isAvailable: boolean;
  scripts: readonly NodeScript[];
  change: (change: (scripts: readonly NodeScript[]) => NodeScript[]) => void;
  /** Whether the scripts, as they are now, will be there the next time. */
  isSaved: boolean;
  /** By the id of the script; one that never ran is not in there. */
  runs: Readonly<Record<string, ScriptRun>>;
  start: (script: NodeScript) => void;
  /** Interrupts the node like Ctrl+C; a second call kills it. */
  stop: (script: NodeScript) => void;
  clearOutput: (id: string) => void;
  /** The script a trial uses. */
  claimedId: string | null;
  /** Hands the script, as it is now, to a trial; null when it cannot be run. */
  claim: (id: string) => ClaimedNode | null;
}

/** A node that has not ended this long (ms) after Ctrl+C gets killed. */
const KILL_MS = 3000;

interface RunningNode {
  id: string;
  /** What it printed last, as far as a line of it can still be needed. */
  tail: string;
  ended: Promise<NodeEnd>;
}

const endLine = (text: string) => (text === '' || text.endsWith('\n') ? text : `${text}\n`);
const lastLineOf = (text: string) => text.trimEnd().split('\n').at(-1) ?? '';

function loadScripts(): NodeScript[] {
  try {
    return parseScripts(localStorage.getItem(SCRIPTS_STORAGE_KEY));
  } catch {
    return parseScripts(null);
  }
}

/** Returns whether it worked: storage may be full or unavailable. */
function saveScripts(scripts: readonly NodeScript[]): boolean {
  try {
    localStorage.setItem(SCRIPTS_STORAGE_KEY, serializeScripts(scripts));
    return true;
  } catch {
    return false;
  }
}

/**
 * The nodes of the learner's own and what they are doing: for the tab they are written in, and
 * for the trials that run them. What was written is kept between sessions.
 */
export function useNodeScripts(api: NodeRunnerApi | undefined): NodeScripts {
  const [scripts, setScripts] = useState<readonly NodeScript[]>(loadScripts);
  // Two changes can come before the next render: the second builds on the first.
  const latest = useRef(scripts);
  const [isSaved, setIsSaved] = useState(true);
  const [runs, setRuns] = useState<Record<string, ScriptRun>>({});
  const [claimedId, setClaimedId] = useState<string | null>(null);
  // By the node's name, as that is what its output comes with.
  const running = useRef(new Map<string, RunningNode>());
  const stopRequested = useRef(new Set<string>());

  const patchRun = (id: string, change: (run: ScriptRun) => ScriptRun) =>
    setRuns((prev) => ({ ...prev, [id]: change(prev[id] ?? IDLE) }));

  const change = (next: (scripts: readonly NodeScript[]) => NodeScript[]) => {
    latest.current = next(latest.current);
    setScripts(latest.current);
    setIsSaved(saveScripts(latest.current));
  };

  useEffect(() => {
    if (!api) return;
    const nodes = running.current;
    const unsubscribe = api.onOutput((name, chunk) => {
      const node = nodes.get(name);
      if (node === undefined) return;
      node.tail = appendOutput(node.tail, chunk);
      patchRun(node.id, (r) => ({ ...r, output: appendOutput(r.output, chunk) }));
    });
    return () => {
      unsubscribe();
      // Nothing could stop the nodes once the app's page is gone.
      for (const name of nodes.keys()) void api.stop(name);
    };
  }, [api]);

  const launch = ({ id, name, code }: NodeScript): Promise<NodeEnd> => {
    const already = running.current.get(name);
    if (already) return already.ended;
    stopRequested.current.delete(name);
    patchRun(id, (r) => ({
      output: appendOutput(endLine(r.output), `[${name} を起動しました]\n`),
      running: true,
      stopRequested: false,
    }));
    const node: Omit<RunningNode, 'ended'> = { id, tail: '' };
    const follow = async (): Promise<NodeEnd> => {
      let outcome: ConsoleOutcome;
      try {
        // Awaited also without the app, so that the node is in the list before it is taken out again.
        outcome = await (api?.run(name, code) ?? Promise.reject(new Error('KaiRos アプリの中ではありません')));
      } catch (e) {
        outcome = { ok: false, error: errorMessage(e) };
      }
      running.current.delete(name);
      const note = describeOutcome(outcome, stopRequested.current.has(name)) ?? `[${name} が終了しました]`;
      patchRun(id, (r) => ({ output: appendOutput(endLine(r.output), `${note}\n`), running: false, stopRequested: false }));
      // The end says it itself, when it can: the last of the output may still be on its way here.
      return { outcome, lastLine: (outcome.ok ? outcome.lastLine : undefined) ?? lastLineOf(node.tail) };
    };
    const ended = follow();
    running.current.set(name, Object.assign(node, { ended }));
    return ended;
  };

  const interrupt = (name: string) => {
    const node = running.current.get(name);
    if (!node) return;
    stopRequested.current.add(name);
    patchRun(node.id, (r) => ({ ...r, stopRequested: true }));
    void api?.stop(name);
  };

  /** Resolves once the node is gone, with whether there was one. */
  const stopForGood = async (name: string): Promise<boolean> => {
    const node = running.current.get(name);
    if (!node) return false;
    interrupt(name);
    const kill = setTimeout(() => interrupt(name), KILL_MS);
    await node.ended;
    clearTimeout(kill);
    return true;
  };

  const claim = (id: string): ClaimedNode | null => {
    const script = scripts.find((s) => s.id === id);
    if (!api || !script || !canRunCode(script.code)) return null;
    setClaimedId(id);
    return {
      name: script.name,
      label: `${script.name}（コード ${codeMark(script.code)}）`,
      start: () => launch(script),
      stop: () => stopForGood(script.name),
      release: () => setClaimedId(null),
    };
  };

  return {
    isAvailable: api !== undefined,
    scripts,
    change,
    isSaved,
    runs,
    start: (script) => void launch(script),
    stop: (script) => interrupt(script.name),
    clearOutput: (id) => patchRun(id, (r) => ({ ...r, output: '' })),
    claimedId,
    claim,
  };
}
