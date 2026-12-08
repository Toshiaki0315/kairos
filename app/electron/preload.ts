import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import { IpcChannels, type KairosApi } from './ipc';
import type { ContainerState } from './container/types';

const api: KairosApi = {
  container: {
    getState: () => ipcRenderer.invoke(IpcChannels.containerGetState),
    start: () => ipcRenderer.invoke(IpcChannels.containerStart),
    stop: () => ipcRenderer.invoke(IpcChannels.containerStop),
    onStateChange: (listener) => {
      const handler = (_event: IpcRendererEvent, state: ContainerState) => listener(state);
      ipcRenderer.on(IpcChannels.containerStateChanged, handler);
      return () => {
        ipcRenderer.removeListener(IpcChannels.containerStateChanged, handler);
      };
    },
  },
};

contextBridge.exposeInMainWorld('kairos', api);
