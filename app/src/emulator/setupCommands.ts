import type { SetupFileApi, SetupMenuCommand } from '../../electron/ipc';

export interface SetupCommands {
  /** `api` whose onMenu also hears `send`; undefined outside the KaiRos app, like `api`. */
  api: SetupFileApi | undefined;
  /** Gives a command as if the file menu had, e.g. a sample opened from a mission. */
  send: (command: SetupMenuCommand) => void;
}

/** Lets the window itself give the file menu's commands, so they go the menu's way. */
export function withLocalCommands(api: SetupFileApi | undefined): SetupCommands {
  if (!api) return { api: undefined, send: () => {} };
  const listeners = new Set<(command: SetupMenuCommand) => void>();
  return {
    api: {
      save: api.save,
      open: api.open,
      openRecent: api.openRecent,
      onDropped: api.onDropped,
      onMenu: (listener) => {
        listeners.add(listener);
        const stopMenu = api.onMenu(listener);
        return () => {
          listeners.delete(listener);
          stopMenu();
        };
      },
    },
    send: (command) => listeners.forEach((listener) => listener(command)),
  };
}
