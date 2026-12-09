import { describe, expect, it } from 'vitest';
import { MAX_HISTORY, MAX_OUTPUT_CHARS, appendOutput, describeOutcome, pushHistory } from './console';

describe('appendOutput', () => {
  it('adds new output to the end', () => {
    expect(appendOutput('a\n', 'b\n')).toBe('a\nb\n');
  });

  it('drops the oldest lines once the output grows past the limit', () => {
    const old = `first line\n${'x'.repeat(MAX_OUTPUT_CHARS - 5)}\n`;

    const result = appendOutput(old, 'newest\n');

    expect(result.length).toBeLessThanOrEqual(MAX_OUTPUT_CHARS);
    expect(result.endsWith('newest\n')).toBe(true);
    expect(result).not.toContain('first line');
  });

  it('cuts at a line break so the first line shown is whole', () => {
    const old = `${'a'.repeat(MAX_OUTPUT_CHARS)}\nwhole line\n`;

    expect(appendOutput(old, 'tail\n')).toBe('whole line\ntail\n');
  });
});

describe('pushHistory', () => {
  it('adds the command as the newest entry', () => {
    expect(pushHistory(['ros2 node list'], 'ros2 topic list')).toEqual(['ros2 node list', 'ros2 topic list']);
  });

  it('does not repeat the command that was just run', () => {
    expect(pushHistory(['ros2 topic list'], 'ros2 topic list')).toEqual(['ros2 topic list']);
  });

  it('forgets the oldest commands past the limit', () => {
    const full = Array.from({ length: MAX_HISTORY }, (_, i) => `echo ${i}`);

    const result = pushHistory(full, 'echo new');

    expect(result).toHaveLength(MAX_HISTORY);
    expect(result[0]).toBe('echo 1');
    expect(result.at(-1)).toBe('echo new');
  });
});

describe('describeOutcome', () => {
  it('says nothing about a command that succeeded', () => {
    expect(describeOutcome({ ok: true, exitCode: 0 })).toBeNull();
  });

  it('shows the exit code of a command that failed', () => {
    expect(describeOutcome({ ok: true, exitCode: 2 })).toBe('[終了コード 2]');
  });

  it('says that a command was stopped', () => {
    expect(describeOutcome({ ok: true, exitCode: null })).toBe('[停止しました]');
    expect(describeOutcome({ ok: true, exitCode: 130 })).toBe('[停止しました]');
  });

  it('shows why a command could not run', () => {
    expect(describeOutcome({ ok: false, error: 'spawn docker ENOENT' })).toBe('[実行できませんでした: spawn docker ENOENT]');
  });
});
