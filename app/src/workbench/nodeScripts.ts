import { DEFAULT_NODE_NAME, MAX_NAME_LENGTH, NODE_NAME_PATTERN, NODE_TEMPLATES, type NodeTemplate } from './nodeTemplates';

/** A node written in the app: what the editor shows and what is saved between sessions. */
export interface NodeScript {
  /** Stays the same when the script is renamed. */
  id: string;
  /** The node's name: unique among the scripts, because it names the file and the running node. */
  name: string;
  code: string;
}

export const SCRIPTS_STORAGE_KEY = 'kairos.nodes.scripts';
export const MAX_SCRIPTS = 10;
/** The limit of what runs the code (PythonNodeRunner.MAX_CODE_BYTES); longer code can still be kept. */
export const MAX_CODE_BYTES = 64 * 1024;

const newId = (scripts: readonly NodeScript[]) => {
  const taken = new Set(scripts.map((s) => s.id));
  let n = scripts.length + 1;
  while (taken.has(String(n))) n++;
  return String(n);
};

function uniqueName(scripts: readonly NodeScript[], wanted: string): string {
  const taken = new Set(scripts.map((s) => s.name));
  if (!taken.has(wanted)) return wanted;
  const numbered = (n: number) => `${wanted.slice(0, MAX_NAME_LENGTH - `_${n}`.length)}_${n}`;
  let n = 2;
  while (taken.has(numbered(n))) n++;
  return numbered(n);
}

export function defaultScripts(): NodeScript[] {
  return addScript([], NODE_TEMPLATES[0]);
}

/** Adds a script made from a template. A name that is taken gets a number, also inside the code. */
export function addScript(scripts: readonly NodeScript[], template: NodeTemplate): NodeScript[] {
  if (scripts.length >= MAX_SCRIPTS) return [...scripts];
  const name = uniqueName(scripts, template.name);
  // The template uses its name for the ROS node and for its topics: a copy gets its own.
  const code = name === template.name ? template.code : template.code.replaceAll(template.name, name);
  return [...scripts, { id: newId(scripts), name, code }];
}

/** A name a node can have, as near as possible to that of the file. */
function nameOfFile(path: string): string {
  const stem = (path.split(/[\\/]/).at(-1) ?? '').replace(/\.py$/i, '');
  const name = stem.toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+/, '');
  if (name === '') return DEFAULT_NODE_NAME;
  return (/^[a-z]/.test(name) ? name : `node_${name}`).slice(0, MAX_NAME_LENGTH);
}

/**
 * Adds a script with the code of a file. Only its line ends are changed: whoever wrote it gave
 * the node and its topics the names they have.
 */
export function addFile(scripts: readonly NodeScript[], path: string, code: string): NodeScript[] {
  if (scripts.length >= MAX_SCRIPTS) return [...scripts];
  return [...scripts, { id: newId(scripts), name: uniqueName(scripts, nameOfFile(path)), code: code.replace(/\r\n?/g, '\n') }];
}

export function updateScript(
  scripts: readonly NodeScript[],
  id: string,
  change: Partial<Pick<NodeScript, 'name' | 'code'>>,
): NodeScript[] {
  return scripts.map((s) => (s.id === id ? { ...s, ...change } : s));
}

/** Removes a script. The last one stays, so the editor always has something to show. */
export function removeScript(scripts: readonly NodeScript[], id: string): NodeScript[] {
  if (scripts.length <= 1) return [...scripts];
  return scripts.filter((s) => s.id !== id);
}

/** Why the script `id` cannot be called `name`, or null when it can. */
export function nameProblem(scripts: readonly NodeScript[], id: string, name: string): string | null {
  if (!NODE_NAME_PATTERN.test(name)) return '名前は小文字で始め、小文字・数字・_ だけを使います（40 文字まで）';
  if (scripts.some((s) => s.id !== id && s.name === name)) return '同じ名前のノードがあります';
  return null;
}

/** Why code of this length cannot be run, or null when it can. */
export function lengthProblem(code: string): string | null {
  const bytes = new TextEncoder().encode(code).length;
  if (bytes <= MAX_CODE_BYTES) return null;
  // Rounded up, so that code just over the limit does not look as if it were within it.
  const kib = Math.ceil((bytes / 1024) * 10) / 10;
  return `コードが長すぎて実行できません（いま ${kib} KiB。${MAX_CODE_BYTES / 1024} KiB まで）`;
}

export function canRunCode(code: string): boolean {
  return code.trim() !== '' && lengthProblem(code) === null;
}

/** Six digits that tell one version of some code from another (FNV-1a, folded to 24 bits). */
export function codeMark(code: string): string {
  let hash = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(code)) hash = Math.imul(hash ^ byte, 0x01000193) >>> 0;
  return ((hash >>> 24) ^ (hash & 0xffffff)).toString(16).padStart(6, '0');
}

export function serializeScripts(scripts: readonly NodeScript[]): string {
  return JSON.stringify(scripts.map(({ id, name, code }) => ({ id, name, code })));
}

/**
 * Reads saved scripts, keeping only what is usable; the default when nothing usable is left. Code
 * that is too long to run stays: what is left out here is gone for good once the rest is saved.
 */
export function parseScripts(stored: string | null): NodeScript[] {
  let entries: unknown;
  try {
    entries = stored === null ? null : JSON.parse(stored);
  } catch {
    entries = null;
  }
  const scripts: NodeScript[] = [];
  for (const entry of Array.isArray(entries) ? entries : []) {
    if (scripts.length >= MAX_SCRIPTS) break;
    if (typeof entry !== 'object' || entry === null) continue;
    const { id, name, code } = entry as Record<string, unknown>;
    if (typeof id !== 'string' || typeof name !== 'string' || typeof code !== 'string') continue;
    if (!NODE_NAME_PATTERN.test(name)) continue;
    if (scripts.some((s) => s.id === id || s.name === name)) continue;
    scripts.push({ id, name, code });
  }
  return scripts.length > 0 ? scripts : defaultScripts();
}
