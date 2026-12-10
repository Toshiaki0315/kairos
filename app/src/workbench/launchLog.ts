/**
 * Reading what `ros2 launch` writes (docker compose logs --timestamps --no-log-prefix): launch's
 * own lines ("[INFO] [device_manager-3]: process started with pid [28]") and what each process
 * prints, prefixed with the process name ("[device_manager-3] [INFO] [1.5] [device_manager]: …").
 */

export type LogLevel = 'DEBUG' | 'INFO' | 'WARN' | 'ERROR' | 'FATAL';
const LEVELS: readonly LogLevel[] = ['DEBUG', 'INFO', 'WARN', 'ERROR', 'FATAL'];

export interface LaunchLogEntry {
  /** Unique within one log, for React keys. */
  id: number;
  /** When docker received the line (RFC 3339), or '' when the line has no time. */
  time: string;
  /** The process as launch names it ("device_manager-3"), "launch" for launch itself, or null. */
  process: string | null;
  /** Whether launch wrote the line itself rather than a process. */
  fromLaunch: boolean;
  level: LogLevel | null;
  /** The ROS logger (usually the node) that logged the line. */
  logger: string | null;
  message: string;
}

const TIMED = /^(\d{4}-\d{2}-\d{2}T\S+) (.*)$/;
const LAUNCH_LINE = /^\[(DEBUG|INFO|WARNING|WARN|ERROR|FATAL)\] \[([^\]]+)\]: (.*)$/;
const PROCESS_LINE = /^\[([^\]]+)\] (.*)$/;
const ROS_LOG = /^\[(DEBUG|INFO|WARN|ERROR|FATAL)\] \[[\d.]+\] \[([^\]]+)\]: (.*)$/;

const levelOf = (text: string): LogLevel => (text === 'WARNING' ? 'WARN' : (text as LogLevel));

export function parseLine(raw: string, id = 0): LaunchLogEntry {
  const timed = TIMED.exec(raw);
  const time = timed ? timed[1] : '';
  const rest = timed ? timed[2] : raw;
  const entry = { id, time, process: null, fromLaunch: false, level: null, logger: null, message: rest };

  const own = LAUNCH_LINE.exec(rest);
  if (own) return { ...entry, process: own[2], fromLaunch: true, level: levelOf(own[1]), message: own[3] };

  const printed = PROCESS_LINE.exec(rest);
  if (!printed) return entry;
  const log = ROS_LOG.exec(printed[2]);
  if (!log) return { ...entry, process: printed[1], message: printed[2] };
  return { ...entry, process: printed[1], level: log[1] as LogLevel, logger: log[2], message: log[3] };
}

const isLaunchLine = (raw: string) => parseLine(raw).fromLaunch;

export interface LaunchProcess {
  name: string;
  pid: number | null;
  state: 'running' | 'finished' | 'died';
  startedAt: string;
  endedAt: string | null;
  /** 0 when it finished cleanly; null while it runs. */
  exitCode: number | null;
}

const LAUNCH_STARTED = /^All log files can be found below /;
const STARTED = /^process started with pid \[(\d+)\]/;
const FINISHED = /^process has finished cleanly/;
const DIED = /^process has died \[pid \d+, exit code (-?\d+)/;

/**
 * The processes of the latest launch, from launch's own lines. A restarted container keeps the
 * log of its earlier runs; each run begins with launch saying where its log files are.
 */
export function launchProcesses(lines: readonly string[]): { launchedAt: string | null; processes: LaunchProcess[] } {
  let launchedAt: string | null = null;
  let processes = new Map<string, LaunchProcess>();
  for (const raw of lines) {
    const { time, process, fromLaunch, message } = parseLine(raw);
    if (!fromLaunch || process === null) continue;
    if (process === 'launch') {
      if (LAUNCH_STARTED.test(message)) {
        launchedAt = time;
        processes = new Map();
      }
      continue;
    }
    const started = STARTED.exec(message);
    if (started) {
      processes.set(process, { name: process, pid: Number(started[1]), state: 'running', startedAt: time, endedAt: null, exitCode: null });
      continue;
    }
    const known = processes.get(process);
    if (!known) continue;
    if (FINISHED.test(message)) processes.set(process, { ...known, state: 'finished', endedAt: time, exitCode: 0 });
    const died = DIED.exec(message);
    if (died) processes.set(process, { ...known, state: 'died', endedAt: time, exitCode: Number(died[1]) });
  }
  return { launchedAt, processes: [...processes.values()] };
}

/** `known` with launch's own lines from `lines` that it does not have yet; `known` itself when there are none. */
export function mergeLifecycle(known: readonly string[], lines: readonly string[]): readonly string[] {
  const seen = new Set(known);
  const added: string[] = [];
  for (const raw of lines) {
    if (seen.has(raw) || !isLaunchLine(raw)) continue;
    seen.add(raw);
    added.push(raw);
  }
  return added.length === 0 ? known : [...known, ...added];
}

export interface LaunchLogState {
  entries: readonly LaunchLogEntry[];
  /** The complete lines the last chunk brought. */
  newLines: readonly string[];
  /** The end of the last chunk, when it did not end a line. */
  partial: string;
  nextId: number;
}

export const emptyLog: LaunchLogState = { entries: [], newLines: [], partial: '', nextId: 1 };

/** Adds a chunk of the log, keeping the last `limit` entries. */
export function appendChunk(state: LaunchLogState, chunk: string, limit: number): LaunchLogState {
  const lines = (state.partial + chunk).split('\n');
  const partial = lines.pop() ?? '';
  const newLines = lines.filter((line) => line !== '');
  let nextId = state.nextId;
  const added = newLines.map((line) => parseLine(line, nextId++));
  return { entries: [...state.entries, ...added].slice(-limit), newLines, partial, nextId };
}

export interface LaunchLogFilter {
  /** One process (as launch names it), or null for all. */
  process: string | null;
  /** The least severe level shown, or null for every line. Lines without a level count as INFO. */
  minLevel: LogLevel | null;
}

export function filterEntries(entries: readonly LaunchLogEntry[], filter: LaunchLogFilter): LaunchLogEntry[] {
  const least = filter.minLevel === null ? 0 : LEVELS.indexOf(filter.minLevel);
  return entries.filter(
    (entry) =>
      (filter.process === null || entry.process === filter.process) &&
      LEVELS.indexOf(entry.level ?? 'INFO') >= least,
  );
}
