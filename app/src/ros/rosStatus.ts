import type { RosConnectionState } from './types';

const LABELS: Record<RosConnectionState, string> = {
  connected: 'rosbridge 接続済み',
  connecting: 'rosbridge 接続中…',
  disconnected: 'rosbridge 未接続',
};

export function describeRosConnection(state: RosConnectionState): string {
  return LABELS[state];
}
