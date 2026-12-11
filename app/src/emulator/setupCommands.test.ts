import { describe, expect, it, vi } from 'vitest';
import type { SetupFileApi, SetupMenuCommand } from '../../electron/ipc';
import { withLocalCommands } from './setupCommands';

function menuApi() {
  const listeners = new Set<(command: SetupMenuCommand) => void>();
  const api: SetupFileApi = {
    save: vi.fn(),
    open: vi.fn(),
    openRecent: vi.fn(),
    onDropped: vi.fn(),
    onMenu: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return { api, fromMenu: (command: SetupMenuCommand) => listeners.forEach((l) => l(command)) };
}

describe('withLocalCommands', () => {
  it('hands the window\'s own commands to the menu listeners, next to the menu\'s', () => {
    const { api, fromMenu } = menuApi();
    const commands = withLocalCommands(api);
    const heard: SetupMenuCommand[] = [];
    const stop = commands.api!.onMenu((command) => heard.push(command));

    fromMenu({ type: 'open' });
    commands.send({ type: 'sample', id: 'car' });
    expect(heard).toEqual([{ type: 'open' }, { type: 'sample', id: 'car' }]);

    stop();
    fromMenu({ type: 'save' });
    commands.send({ type: 'sample', id: 'amr' });
    expect(heard).toHaveLength(2);
  });

  it('keeps saving and opening files as they were', () => {
    const { api } = menuApi();
    expect(withLocalCommands(api).api!.save).toBe(api.save);
    expect(withLocalCommands(api).api!.open).toBe(api.open);
    expect(withLocalCommands(api).api!.openRecent).toBe(api.openRecent);
    expect(withLocalCommands(api).api!.onDropped).toBe(api.onDropped);
  });

  it('has nothing to hand commands to outside the KaiRos app', () => {
    const commands = withLocalCommands(undefined);
    expect(commands.api).toBeUndefined();
    expect(() => commands.send({ type: 'sample', id: 'car' })).not.toThrow();
  });
});
