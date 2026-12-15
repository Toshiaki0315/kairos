import { app, BrowserWindow, dialog, ipcMain, Menu, type MessageBoxOptions, type OpenDialogOptions, type SaveDialogOptions } from 'electron';
import { readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Bags } from './bag/Bags';
import { ContainerConsole } from './console/ContainerConsole';
import { ContainerManager } from './container/ContainerManager';
import { listenForDevRestart } from './devRestart';
import { regularFileSize } from './fileSize';
import { LaunchLog } from './launch/LaunchLog';
import { menuTemplate } from './menu';
import { SAMPLES } from '../src/emulator/samples';
import { NodeCommandRunner } from './container/NodeCommandRunner';
import { resolveComposePath } from './composePath';
import { NodeFiles } from './nodes/NodeFiles';
import { PythonNodeManager } from './nodes/PythonNodeManager';
import { IpcChannels, type SetupMenuCommand } from './ipc';
import { registerIpcHandlers, type IpcListener } from './ipcHandlers';
import { createQuitHandler, describeColimaStop, shouldKeepBackend, shutdownBackend } from './quitFlow';
import { RecentSetups } from './setup/RecentSetups';
import { SetupFiles } from './setup/SetupFiles';
import { TrialFiles } from './trial/TrialFiles';
import { guardWindow, trustedSender } from './windowSecurity';

// The name in the window title, the menus and the about panel. macOS names the menu bar after the
// bundle instead: productName for the built KaiRos.app, and scripts/dev-app-name.mjs for the
// Electron.app that `make dev` runs.
const APP_NAME = 'KaiRos';

let mainWindow: BrowserWindow | null = null;

const devServerUrl = process.env.VITE_DEV_SERVER_URL;
const indexFile = path.join(__dirname, '../dist/index.html');
/** The one page the window shows, and the only one whose IPC messages are answered. */
const appUrl = devServerUrl ?? pathToFileURL(indexFile).href;

const commandRunner = new NodeCommandRunner();
const composePath = resolveComposePath({
  isPackaged: app.isPackaged,
  appPath: app.getAppPath(),
  resourcesPath: process.resourcesPath,
});

const containerManager = new ContainerManager({ runner: commandRunner, composePath });

// What everything that runs a command in the ROS 2 container is made from.
const inContainer = {
  streamer: commandRunner,
  runner: commandRunner,
  composePath,
  env: () => containerManager.commandEnv(),
};
/** A console of its own for each user: a console runs one command at a time. */
const createConsole = () => new ContainerConsole(inContainer);

const containerConsole = createConsole();

// Every node written in the app runs through a console of its own, so nodes run side by side
// and none of them blocks the console tab.
const pythonNodes = new PythonNodeManager(createConsole);

const bags = new Bags({
  console: createConsole(),
  runner: inContainer.runner,
  composePath,
  env: inContainer.env,
});
/** A recording has to be closed before its container goes; a failure must not keep that from stopping. */
const endBag = () => bags.stop().catch(() => undefined);

const launchLog = new LaunchLog(inContainer);

containerManager.onStateChange((state) => {
  mainWindow?.webContents.send(IpcChannels.containerStateChanged, state);
});

// In the app's own folder, so each profile (the E2E tests use their own) has its own list.
const recentSetupsFile = () => path.join(app.getPath('userData'), 'recent-setups.json');
const recentSetups = new RecentSetups({
  read: () => readFile(recentSetupsFile(), 'utf8').catch(() => null),
  write: (text) => writeFile(recentSetupsFile(), text, 'utf8'),
});

// dialog is read at each call, not bound here, so the E2E tests can stand in for the dialogs.
const dialogs = {
  showSaveDialog: (options: SaveDialogOptions) =>
    mainWindow ? dialog.showSaveDialog(mainWindow, options) : dialog.showSaveDialog(options),
  showOpenDialog: (options: OpenDialogOptions) =>
    mainWindow ? dialog.showOpenDialog(mainWindow, options) : dialog.showOpenDialog(options),
};
const fileSize = (file: string) => regularFileSize(file, stat);

const setupFiles = new SetupFiles(
  dialogs,
  {
    writeFile: (file, text) => writeFile(file, text, 'utf8'),
    readFile: (file) => readFile(file, 'utf8'),
    size: fileSize,
  },
  () => app.getPath('documents'),
  recentSetups,
);

const trialFiles = new TrialFiles(
  dialogs.showSaveDialog,
  (file, text) => writeFile(file, text, 'utf8'),
  () => app.getPath('documents'),
);

const nodeFiles = new NodeFiles(
  dialogs,
  { writeFile: (file, text) => writeFile(file, text, 'utf8'), readFile: (file) => readFile(file), size: fileSize },
  () => app.getPath('documents'),
);

/** ipcMain.handle, answering only the app's own page. */
function handle(channel: string, listener: IpcListener): void {
  ipcMain.handle(channel, (event, ...args: unknown[]) => {
    if (!trustedSender(event, appUrl)) throw new Error(`${channel}: not from the app's page`);
    return listener(event, ...args);
  });
}

/** Ends the console's command and the nodes written in the app: interrupt, then kill what is still there. */
async function endConsoleCommands(): Promise<void> {
  launchLog.unfollow();
  await Promise.all([
    containerConsole.end(),
    pythonNodes.endAll(),
    endBag(),
  ]);
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    title: APP_NAME,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  guardWindow(mainWindow.webContents, appUrl);
  if (devServerUrl) {
    void mainWindow.loadURL(devServerUrl);
  } else {
    void mainWindow.loadFile(indexFile);
  }

  // A reloaded or closed window can no longer stop its command or its nodes, so end them here.
  mainWindow.webContents.on('did-start-loading', () => void endConsoleCommands());

  mainWindow.on('closed', () => {
    void endConsoleCommands();
    mainWindow = null;
  });
}

const toWindow = (command: SetupMenuCommand) => mainWindow?.webContents.send(IpcChannels.setupMenu, command);

/** Builds the application menu; again whenever the list of recent setups changes. */
function setMenu(): void {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate(
      menuTemplate(APP_NAME, process.platform, {
        openSetup: () => toWindow({ type: 'open' }),
        saveSetup: () => toWindow({ type: 'save' }),
        openSample: (id) => toWindow({ type: 'sample', id }),
        openRecent: (file) => toWindow({ type: 'recent', path: file }),
        clearRecent: () => void recentSetups.clear(),
        recent: recentSetups.list(),
        samples: SAMPLES,
      }),
    ),
  );
}

app.whenReady().then(async () => {
  await recentSetups.load();
  setMenu();
  recentSetups.onChange(setMenu);
  app.setAboutPanelOptions({ applicationName: APP_NAME, applicationVersion: app.getVersion() });
  registerIpcHandlers(handle, {
    containerManager,
    containerConsole,
    pythonNodes,
    launchLog,
    setupFiles,
    nodeFiles,
    trialFiles,
    bags,
    endBag,
  });
  createWindow();
  // The stack may already be running from a previous session or the CLI.
  void containerManager.refresh();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

async function confirmStopColima(otherContainers: string[]): Promise<boolean> {
  const options: MessageBoxOptions = {
    type: 'question',
    buttons: ['Colima も終了する', 'Colima は終了しない'],
    defaultId: 0,
    cancelId: 1,
    ...describeColimaStop(otherContainers),
  };
  const { response } = mainWindow
    ? await dialog.showMessageBox(mainWindow, options)
    : await dialog.showMessageBox(options);
  return response === 0;
}

// In `make dev`, the dev server restarts the app after each edit of the main process. The stack stays
// up for the next app, so what this one runs in the container has to end here.
let devRestarting = false;
if (!app.isPackaged && process.env.VITE_DEV_SERVER_URL) {
  listenForDevRestart(process, () => {
    devRestarting = true;
    return endConsoleCommands();
  });
}

// Quitting waits for the backend to stop.
app.on(
  'before-quit',
  createQuitHandler({
    shutdown: async () => {
      await endBag();
      await shutdownBackend({
        manager: containerManager,
        confirmStopColima,
        keepBackend: shouldKeepBackend({ env: process.env, devRestarting }),
      });
    },
    quit: () => app.quit(),
  }),
);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
