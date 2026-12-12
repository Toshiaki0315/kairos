import { SAFETY_CONTROLLER_DEVICE } from './devices';
import { GUI_NODE, type Senders } from './rosGraph';

const CONTROLLER_NODE = `/${SAFETY_CONTROLLER_DEVICE}`;

/** Who sends on `topic` besides this window. */
export const otherSenders = (senders: Senders, topic: string) => (senders[topic] ?? []).filter((node) => node !== GUI_NODE);

/** What the learner knows a node that drives a base by. */
export function driverName(node: string): string {
  if (node === GUI_NODE) return 'この画面のスライダーか「トピック送信」';
  if (/^\/_ros2cli_/.test(node)) return 'ros2 コマンド';
  return node === CONTROLLER_NODE ? '安全制御' : node;
}

/**
 * Why runs of `base` would say nothing about what drives it, or null when they do. The base
 * follows whatever command came last, so those of two nodes take turns.
 */
export function driversProblem(base: string, drivers: readonly string[]): string | null {
  if (drivers.length === 0) return `${base} に指令を送るノードがありません`;
  if (drivers.length === 1) return null;
  const mixed = `${base} への指令が混ざります（${drivers.map(driverName).join('・')}）。送るノードを 1 つだけにしてください`;
  return drivers.includes(CONTROLLER_NODE)
    ? `${mixed}。安全制御は、カードの「停止（Kill）」で止めます（「有効」を切るだけでは、指令は止まりません）`
    : mixed;
}
