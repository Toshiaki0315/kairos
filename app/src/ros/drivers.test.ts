import { describe, expect, it } from 'vitest';
import { driverName, driversProblem, otherSenders } from './drivers';

describe('driversProblem', () => {
  it('has nothing to say of one node that drives the base, whichever it is', () => {
    expect(driversProblem('rover', ['/safety_controller'])).toBeNull();
    expect(driversProblem('rover', ['/my_stopper'])).toBeNull();
  });

  it('says that nobody drives it', () => {
    expect(driversProblem('rover', [])).toBe('rover に指令を送るノードがありません');
  });

  it('names those whose commands get mixed', () => {
    const problem = driversProblem('rover', ['/my_stopper', '/other'])!;

    expect(problem).toContain('rover への指令が混ざります（/my_stopper・/other）');
    expect(problem).not.toContain('停止（Kill）');
  });

  it('says how to stop the safety controller, as switching it off does not', () => {
    const problem = driversProblem('rover', ['/my_stopper', '/safety_controller'])!;

    expect(problem).toContain('（/my_stopper・安全制御）');
    expect(problem).toContain('「停止（Kill）」');
    expect(problem).toContain('「有効」を切るだけでは');
  });
});

describe('driverName', () => {
  it('calls the window what the learner knows it by', () => {
    expect(driverName('/rosbridge_websocket')).toBe('この画面のスライダーか「トピック送信」');
    expect(driverName('/safety_controller')).toBe('安全制御');
    expect(driverName('/my_stopper')).toBe('/my_stopper');
    // Its number is another one each time.
    expect(driverName('/_ros2cli_4711')).toBe('ros2 コマンド');
  });
});

describe('otherSenders', () => {
  it('tells who sends on a topic besides this window', () => {
    const senders = { '/a': ['/my_stopper', '/rosbridge_websocket'], '/b': ['/rosbridge_websocket'] };

    expect(otherSenders(senders, '/a')).toEqual(['/my_stopper']);
    expect(otherSenders(senders, '/b')).toEqual([]);
    expect(otherSenders(senders, '/c')).toEqual([]);
  });
});
