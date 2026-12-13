import { app, BrowserWindow, dialog, ipcMain, Menu, type IpcMainInvokeEvent, type MessageBoxOptions, type OpenDialogOptions, type SaveDialogOptions } from 'electron';
import { readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Bags } from './bag/Bags';
import { ContainerConsole } from './console/ContainerConsole';
import { ContainerManager } from './container/ContainerManager';
import { listenForDevRestart } from './devRestart';
import { LAUNCH_COMMAND, LAUNCH_FILE, LaunchLog } from './launch/LaunchLog';
import { menuTemplate } from './menu';
import { SAMPLES } from '../src/emulator/samples';
import { NodeCommandRunner } from './container/NodeCommandRunner';
import { resolveComposePath } from './composePath';
import { NodeFiles } from './nodes/NodeFiles';
import { PythonNodeManager } from './nodes/PythonNodeManager';
import { IpcChannels, type ConsoleOutcome, type IpcResult, type LaunchFileResult, type LaunchLinesResult, type RecordingsResult, type SetupMenuCommand } from './ipc';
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

const containerConsole = new ContainerConsole({
  streamer: commandRunner,
  runner: commandRunner,
  composePath,
  env: () => containerManager.commandEnv(),
});

// Every node written in the app runs through a console of its own, so nodes run side by side
// and none of them blocks the console tab.
const pythonNodes = new PythonNodeManager(
  () =>
    new ContainerConsole({
      streamer: commandRunner,
      runner: commandRunner,
      composePath,
      env: () => containerManager.commandEnv(),
    }),
);

const bags = new Bags({
  console: new ContainerConsole({
    streamer: commandRunner,
    runner: commandRunner,
    composePath,
    env: () => containerManager.commandEnv(),
  }),
  runner: commandRunner,
  composePath,
  env: () => containerManager.commandEnv(),
});
/** A recording has to be closed before its container goes; a failure must not keep that from stopping. */
const endBag = () => bags.stop().catch(() => undefined);

const launchLog = new LaunchLog({
  streamer: commandRunner,
  runner: commandRunner,
  composePath,
  env: () => containerManager.commandEnv(),
});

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
const fileSize = async (file: string) => (await stat(file)).size;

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

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

async function toIpcResult(task: () => Promise<void>): Promise<IpcResult> {
  try {
    await task();
    return { ok: true };
  } catch (error) {
    return { ok: false, error: messageOf(error) };
  }
}

/** ipcMain.handle, answering only the app's own page. */
function handle(channel: string, listener: (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown): void {
  ipcMain.handle(channel, (event, ...args: unknown[]) => {
    if (!trustedSender(event, appUrl)) throw new Error(`${channel}: not from the app's page`);
    return listener(event, ...args);
  });
}

function registerIpcHandlers(): void {
  handle(IpcChannels.containerGetState, () => containerManager.getState());
  handle(IpcChannels.containerStart, () => toIpcResult(() => containerManager.start()));
  handle(IpcChannels.containerStop, () => 
    toIpcResult(async () => {
      await endBag();
      await containerManager.stop();
    }),
  );
  handle(IpcChannels.consoleRun, async (event, commandLine: unknown): Promise<ConsoleOutcome> => {
    try {
      const { exitCode } = await containerConsole.run(String(commandLine), (chunk) => {
        if (!event.sender.isDestroyed()) event.sender.send(IpcChannels.consoleOutput, chunk);
      });
      return { ok: true, exitCode };
    } catch (error) {
      return { ok: false, error: messageOf(error) };
    }
  });
  handle(IpcChannels.consoleStop, () => containerConsole.stop());
  handle(IpcChannels.nodeRun, async (event, name: unknown, code: unknown): Promise<ConsoleOutcome> => {
    try {
      const nodeName = String(name);
      const { exitCode } = await pythonNodes.run(nodeName, String(code), (chunk) => {
        if (!event.sender.isDestroyed()) event.sender.send(IpcChannels.nodeOutput, nodeName, chunk);
      });
      return { ok: true, exitCode };
    } catch (error) {
      return { ok: false, error: messageOf(error) };
    }
  });
  handle(IpcChannels.nodeStop, (_event, name: unknown) => pythonNodes.stop(String(name)));
  handle(IpcChannels.launchReadFile, async (): Promise<LaunchFileResult> => {
    try {
      return { ok: true, command: LAUNCH_COMMAND, path: LAUNCH_FILE, text: await launchLog.readFile() };
    } catch (error) {
      return { ok: false, error: messageOf(error) };
    }
  });
  handle(IpcChannels.launchLifecycle, async (): Promise<LaunchLinesResult> => {
    try {
      return { ok: true, lines: await launchLog.lifecycle() };
    } catch (error) {
      return { ok: false, error: messageOf(error) };
    }
  });
  handle(IpcChannels.launchFollow, (event) =>
    toIpcResult(() =>
      launchLog.follow((chunk) => {
        if (!event.sender.isDestroyed()) event.sender.send(IpcChannels.launchOutput, chunk);
      }),
    ),
  );
  handle(IpcChannels.launchUnfollow, () => launchLog.unfollow());
  handle(IpcChannels.setupSave, (_event, text: unknown) =>
    typeof text === 'string' ? setupFiles.save(text) : { ok: false, error: 'text must be a string' },
  );
  handle(IpcChannels.nodeSave, (_event, name: unknown, code: unknown) =>
    typeof name === 'string' && typeof code === 'string' ? nodeFiles.save(name, code) : { ok: false, error: 'name and code must be strings' },
  );
  handle(IpcChannels.nodeOpen, () => nodeFiles.open());
  handle(IpcChannels.trialSave, (_event, csv: unknown) =>
    typeof csv === 'string' ? trialFiles.save(csv) : { ok: false, error: 'csv must be a string' },
  );
  handle(IpcChannels.bagList, async (): Promise<RecordingsResult> => {
    try {
      return { ok: true, recordings: await bags.list() };
    } catch (error) {
      return { ok: false, error: messageOf(error) };
    }
  });
  handle(IpcChannels.bagRecord, (event, note: unknown) =>
    toIpcResult(() =>
      bags.record(String(note), () => {
        if (!event.sender.isDestroyed()) event.sender.send(IpcChannels.bagStarted);
      }),
    ),
  );
  handle(IpcChannels.bagPlay, (_event, id: unknown) => toIpcResult(() => bags.play(String(id))));
  handle(IpcChannels.bagStop, () => endBag());
  handle(IpcChannels.bagRemove, (_event, id: unknown) => toIpcResult(() => bags.remove(String(id))));
  handle(IpcChannels.setupOpen, () => setupFiles.open());
  handle(IpcChannels.setupOpenDropped, (_event, file: unknown) =>
    typeof file === 'string' ? setupFiles.openDropped(file) : { ok: false, error: 'path must be a string' },
  );
  handle(IpcChannels.setupOpenRecent, (_event, file: unknown) =>
    typeof file === 'string' ? setupFiles.openRecent(file) : { ok: false, error: 'path must be a string' },
  );
}

/** Ends the console's command and the nodes written in the app: interrupt, then kill what is still there. */
async function endConsoleCommands(): Promise<void> {
  launchLog.unfollow();
  await Promise.all([
    containerConsole.stop().then(() => containerConsole.stop()),
    pythonNodes.stopAll().then(() => pythonNodes.stopAll()),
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
  registerIpcHandlers();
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
