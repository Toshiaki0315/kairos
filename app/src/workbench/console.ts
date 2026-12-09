import type { ConsoleOutcome } from '../../electron/ipc';

/** The console keeps this much output; older lines are dropped. */
export const MAX_OUTPUT_CHARS = 100_000;

export const MAX_HISTORY = 50;

/** Commands offered as suggestions while typing. */
export const EXAMPLE_COMMANDS: readonly string[] = [
  'ros2 node list',
  'ros2 topic list -t',
  'ros2 topic echo /sensors/front/distance',
  'ros2 topic info /motors/main/cmd_vel -v',
  'ros2 topic hz /sensors/front/distance',
  'ros2 service list',
  'ros2 param list /safety_controller',
  'ros2 param get /safety_controller threshold',
  'ros2 interface show geometry_msgs/msg/Twist',
];

/** Exit code of a command ended by Ctrl+C (128 + SIGINT). */
const INTERRUPTED = 130;

/** Adds output to the end, dropping the oldest lines once it grows past the limit. */
export function appendOutput(output: string, chunk: string): string {
  const all = output + chunk;
  if (all.length <= MAX_OUTPUT_CHARS) return all;
  const tail = all.slice(-MAX_OUTPUT_CHARS);
  // Start at a line break, so the first line shown is a whole one.
  return tail.slice(tail.indexOf('\n') + 1);
}

/** Adds a command as the newest history entry, without repeating the one just run. */
export function pushHistory(history: readonly string[], commandLine: string): string[] {
  if (history.at(-1) === commandLine) return [...history];
  return [...history, commandLine].slice(-MAX_HISTORY);
}

/** The line shown after a command ends, or null when it simply succeeded. */
export function describeOutcome(outcome: ConsoleOutcome, stopped = false): string | null {
  if (!outcome.ok) return `[実行できませんでした: ${outcome.error}]`;
  if (stopped || outcome.exitCode === null || outcome.exitCode === INTERRUPTED) return '[停止しました]';
  return outcome.exitCode === 0 ? null : `[終了コード ${outcome.exitCode}]`;
}
