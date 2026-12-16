import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron';
import { IpcChannels, type KairosApi } from './ipc';
import type { ContainerState } from './container/types';
import type { SetupMenuCommand, SetupOpenResult } from './ipc';
import { afterItsOutput } from './endOfOutput';
import { droppedFilePath } from './setup/drop';

/** Hears the marks the main process sends on `channel` after the last output of a call. */
const onEnded = (channel: string) => (listener: (token: string) => void) => {
  const handler = (_event: IpcRendererEvent, token: string) => listener(token);
  ipcRenderer.on(channel, handler);
  return () => {
    ipcRenderer.removeListener(channel, handler);
  };
};

// A setup file dropped on the window opens like one picked from the menu. The path comes from
// the drop here, in the preload's own world: the page gets what was read, and cannot name a file.
const dropListeners = new Set<(opened: SetupOpenResult) => void>();
const carriesFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files') ?? false;
window.addEventListener('dragover', (event) => {
  if (carriesFiles(event)) event.preventDefault();
});
window.addEventListener('drop', (event) => {
  if (!carriesFiles(event)) return;
  // Left alone, the window would navigate to the file.
  event.preventDefault();
  const path = droppedFilePath(event.dataTransfer?.files, (file) => webUtils.getPathForFile(file));
  if (path === null) return;
  void ipcRenderer
    .invoke(IpcChannels.setupOpenDropped, path)
    .then((opened: SetupOpenResult) => dropListeners.forEach((listener) => listener(opened)));
});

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
    // Answered once the output is all there: see afterItsOutput.
    run: (commandLine) =>
      afterItsOutput(onEnded(IpcChannels.consoleEnded), (token) => ipcRenderer.invoke(IpcChannels.consoleRun, commandLine, token)),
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
    run: (name, code) =>
      afterItsOutput(onEnded(IpcChannels.nodeEnded), (token) => ipcRenderer.invoke(IpcChannels.nodeRun, name, code, token)),
    stop: (name) => ipcRenderer.invoke(IpcChannels.nodeStop, name),
    onOutput: (listener) => {
      const handler = (_event: IpcRendererEvent, name: string, chunk: string) => listener(name, chunk);
      ipcRenderer.on(IpcChannels.nodeOutput, handler);
      return () => {
        ipcRenderer.removeListener(IpcChannels.nodeOutput, handler);
      };
    },
  },
  nodeFiles: {
    save: (name, code) => ipcRenderer.invoke(IpcChannels.nodeSave, name, code),
    open: () => ipcRenderer.invoke(IpcChannels.nodeOpen),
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
    onDropped: (listener) => {
      dropListeners.add(listener);
      return () => {
        dropListeners.delete(listener);
      };
    },
  },
  trial: {
    save: (csv) => ipcRenderer.invoke(IpcChannels.trialSave, csv),
  },
  bags: {
    list: () => ipcRenderer.invoke(IpcChannels.bagList),
    record: (note) => ipcRenderer.invoke(IpcChannels.bagRecord, note),
    onStarted: (listener) => {
      const handler = () => listener();
      ipcRenderer.on(IpcChannels.bagStarted, handler);
      return () => {
        ipcRenderer.removeListener(IpcChannels.bagStarted, handler);
      };
    },
    play: (id) => ipcRenderer.invoke(IpcChannels.bagPlay, id),
    stop: () => ipcRenderer.invoke(IpcChannels.bagStop),
    remove: (id) => ipcRenderer.invoke(IpcChannels.bagRemove, id),
  },
};

contextBridge.exposeInMainWorld('kairos', api);
