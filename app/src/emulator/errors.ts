import { ServiceConnectionLostError } from '../ros/types';

export function errorMessage(e: unknown): string {
  if (e instanceof ServiceConnectionLostError) return `接続が切れました。${e.service} の結果は受け取れません。`;
  return e instanceof Error ? e.message : String(e);
}

/**
 * Tells why the state of a node could not be read, unless the connection ended meanwhile: that
 * shows elsewhere, and the state is read again once connected.
 */
export function reportUnread(e: unknown, onError: (message: string) => void): void {
  if (!(e instanceof ServiceConnectionLostError)) onError(errorMessage(e));
}
