import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import { IpcChannels, type KairosApi } from './ipc';
import type { ContainerState } from './container/types';
import type { SetupMenuCommand } from './ipc';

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
  console: {
    run: (commandLine) => ipcRenderer.invoke(IpcChannels.consoleRun, commandLine),
    stop: () => ipcRenderer.invoke(IpcChannels.consoleStop),
    onOutput: (listener) => {
      const handler = (_event: IpcRendererEvent, chunk: string) => listener(chunk);
      ipcRenderer.on(IpcChannels.consoleOutput, handler);
      return () => {
        ipcRenderer.removeListener(IpcChannels.consoleOutput, handler);
      };
    },
  },
  nodes: {
    run: (name, code) => ipcRenderer.invoke(IpcChannels.nodeRun, name, code),
    stop: (name) => ipcRenderer.invoke(IpcChannels.nodeStop, name),
    onOutput: (listener) => {
      const handler = (_event: IpcRendererEvent, name: string, chunk: string) => listener(name, chunk);
      ipcRenderer.on(IpcChannels.nodeOutput, handler);
      return () => {
        ipcRenderer.removeListener(IpcChannels.nodeOutput, handler);
      };
    },
  },
  launch: {
    readFile: () => ipcRenderer.invoke(IpcChannels.launchReadFile),
    lifecycle: () => ipcRenderer.invoke(IpcChannels.launchLifecycle),
    follow: () => ipcRenderer.invoke(IpcChannels.launchFollow),
    unfollow: () => ipcRenderer.invoke(IpcChannels.launchUnfollow),
    onOutput: (listener) => {
      const handler = (_event: IpcRendererEvent, chunk: string) => listener(chunk);
      ipcRenderer.on(IpcChannels.launchOutput, handler);
      return () => {
        ipcRenderer.removeListener(IpcChannels.launchOutput, handler);
      };
    },
  },
  setup: {
    save: (text) => ipcRenderer.invoke(IpcChannels.setupSave, text),
    open: () => ipcRenderer.invoke(IpcChannels.setupOpen),
    openRecent: (path) => ipcRenderer.invoke(IpcChannels.setupOpenRecent, path),
    onMenu: (listener) => {
      const handler = (_event: IpcRendererEvent, command: SetupMenuCommand) => listener(command);
      ipcRenderer.on(IpcChannels.setupMenu, handler);
      return () => {
        ipcRenderer.removeListener(IpcChannels.setupMenu, handler);
      };
    },
  },
};

contextBridge.exposeInMainWorld('kairos', api);
