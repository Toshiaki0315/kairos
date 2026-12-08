import type { ContainerState } from './container/types';

export const IpcChannels = {
  containerGetState: 'container:get-state',
  containerStart: 'container:start',
  containerStop: 'container:stop',
  containerStateChanged: 'container:state-changed',
} as const;

/** Result of an invoke call; errors are serialized as messages so the renderer can display them. */
export type IpcResult = { ok: true } | { ok: false; error: string };

/** API exposed to the renderer as window.kairos via contextBridge. */
export interface KairosApi {
  container: {
    getState(): Promise<ContainerState>;
    start(): Promise<IpcResult>;
    stop(): Promise<IpcResult>;
    onStateChange(listener: (state: ContainerState) => void): () => void;
  };
}
