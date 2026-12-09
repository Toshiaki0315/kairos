import { describe, expect, it } from 'vitest';
import { appendLog, defaultMessage, formatMessage, hasForm, parseMessageJson, validateTopicName } from './injector';

describe('defaultMessage', () => {
  it('starts each known type at zero', () => {
    expect(defaultMessage('std_msgs/msg/Float32')).toEqual({ data: 0 });
    expect(defaultMessage('std_msgs/msg/Bool')).toEqual({ data: false });
    expect(defaultMessage('geometry_msgs/msg/Twist')).toEqual({
      linear: { x: 0, y: 0, z: 0 },
      angular: { x: 0, y: 0, z: 0 },
    });
  });

  it('starts other types as an empty object to fill in as JSON', () => {
    expect(defaultMessage('std_msgs/msg/String')).toEqual({});
  });
});

describe('hasForm', () => {
  it('offers input fields only for Float32, Bool and Twist', () => {
    expect(hasForm('std_msgs/msg/Float32')).toBe(true);
    expect(hasForm('std_msgs/msg/Bool')).toBe(true);
    expect(hasForm('geometry_msgs/msg/Twist')).toBe(true);
    expect(hasForm('std_msgs/msg/String')).toBe(false);
  });
});

describe('parseMessageJson', () => {
  it('accepts a JSON object', () => {
    expect(parseMessageJson('{"data": "hi"}')).toEqual({ ok: true, message: { data: 'hi' } });
  });

  it('rejects text that is not JSON, or JSON that is not an object', () => {
    expect(parseMessageJson('{data: 1}')).toMatchObject({ ok: false, error: expect.stringContaining('JSON') });
    expect(parseMessageJson('[1, 2]')).toMatchObject({ ok: false, error: expect.stringContaining('オブジェクト') });
    expect(parseMessageJson('3')).toMatchObject({ ok: false });
    expect(parseMessageJson('null')).toMatchObject({ ok: false });
  });
});

describe('validateTopicName', () => {
  it.each(['/emergency_stop', '/motors/main/cmd_vel', '/a1/b_2'])('accepts %s', (name) => {
    expect(validateTopicName(name)).toBeNull();
  });

  it.each([
    ['', '入力'],
    ['cmd_vel', '/'],
    ['/has space', '使えません'],
    ['/trailing/', '/'],
    ['/double//slash', '/'],
    ['/1starts_with_digit', '数字'],
  ])('rejects %j', (name, reason) => {
    expect(validateTopicName(name)).toContain(reason);
  });
});

describe('appendLog', () => {
  it('keeps the newest entries first, up to the limit', () => {
    let log: string[] = [];
    for (let i = 1; i <= 5; i++) log = appendLog(log, `#${i}`, 3);
    expect(log).toEqual(['#5', '#4', '#3']);
  });
});

describe('formatMessage', () => {
  it('puts each field on its own line and keeps nested vectors on one line', () => {
    expect(formatMessage({ linear: { x: 0.5, y: 0, z: 0 }, angular: { x: 0, y: 0, z: -1 } })).toBe(
      '{\n  "linear": { "x": 0.5, "y": 0, "z": 0 },\n  "angular": { "x": 0, "y": 0, "z": -1 }\n}',
    );
    expect(formatMessage({ data: 15 })).toBe('{\n  "data": 15\n}');
  });
});
