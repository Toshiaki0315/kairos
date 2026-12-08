import type { KairosApi } from '../electron/ipc';

declare global {
  interface Window {
    kairos: KairosApi;
  }
}
