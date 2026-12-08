import { describe, expect, it } from 'vitest';
import { describeRosConnection } from './rosStatus';

describe('describeRosConnection', () => {
  it('labels each connection state for the header', () => {
    expect(describeRosConnection('connected')).toBe('rosbridge 接続済み');
    expect(describeRosConnection('connecting')).toBe('rosbridge 接続中…');
    expect(describeRosConnection('disconnected')).toBe('rosbridge 未接続');
  });
});
