import { app, BrowserWindow, ipcMain } from 'electron';
import path from 'node:path';
import { ContainerManager } from './container/ContainerManager';
import { NodeCommandRunner } from './container/NodeCommandRunner';
import { resolveComposePath } from './composePath';
import { IpcChannels, type IpcResult } from './ipc';

let mainWindow: BrowserWindow | null = null;

const containerManager = new ContainerManager({
  runner: new NodeCommandRunner(),
  composePath: resolveComposePath({
    isPackaged: app.isPackaged,
    appPath: app.getAppPath(),
    resourcesPath: process.resourcesPath,
  }),
});

containerManager.onStateChange((state) => {
  mainWindow?.webContents.send(IpcChannels.containerStateChanged, state);
});

async function toIpcResult(task: () => Promise<void>): Promise<IpcResult> {
  try {
    await task();
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

function registerIpcHandlers(): void {
  ipcMain.handle(IpcChannels.containerGetState, () => containerManager.getState());
  ipcMain.handle(IpcChannels.containerStart, () => toIpcResult(() => containerManager.start()));
  ipcMain.handle(IpcChannels.containerStop, () => toIpcResult(() => containerManager.stop()));
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    title: 'KaiRos',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  if (devServerUrl) {
    void mainWindow.loadURL(devServerUrl);
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(() => {
  registerIpcHandlers();
  createWindow();
  // The stack may already be running from a previous session or the CLI.
  void containerManager.refresh();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
