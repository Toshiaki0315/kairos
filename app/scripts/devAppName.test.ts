import { describe, expect, it, vi } from 'vitest';
import { renameDevApp } from './dev-app-name.mjs';

const APP = '/repo/app/node_modules/electron/dist/Electron.app';
const PLIST = `${APP}/Contents/Info.plist`;

/** Plays plutil and codesign on an Info.plist holding these names. */
function tools(names: Record<string, string>) {
  const plist = { ...names };
  const run = vi.fn((command: string, args: string[]) => {
    if (command === 'plutil' && args[0] === '-extract') {
      const value = plist[args[1]];
      if (value === undefined) throw new Error(`No value at that key path: ${args[1]}`);
      return `${value}\n`;
    }
    if (command === 'plutil' && args[0] === '-replace') plist[args[1]] = args[3];
    return '';
  });
  return { run, plist };
}

describe('renameDevApp', () => {
  it("names the development Electron.app after the app and signs it again, ad hoc", () => {
    const { run, plist } = tools({ CFBundleName: 'Electron', CFBundleDisplayName: 'Electron' });

    expect(renameDevApp({ appPath: APP, appName: 'KaiRos', platform: 'darwin', run })).toBe('renamed');

    expect(plist).toEqual({ CFBundleName: 'KaiRos', CFBundleDisplayName: 'KaiRos' });
    expect(run).toHaveBeenCalledWith('plutil', ['-replace', 'CFBundleName', '-string', 'KaiRos', PLIST]);
    expect(run).toHaveBeenLastCalledWith('codesign', ['--force', '--deep', '--sign', '-', APP]);
  });

  it('adds the display name when the bundle has none', () => {
    const { run, plist } = tools({ CFBundleName: 'Electron' });

    expect(renameDevApp({ appPath: APP, appName: 'KaiRos', platform: 'darwin', run })).toBe('renamed');
    expect(plist.CFBundleDisplayName).toBe('KaiRos');
  });

  it('leaves a bundle that already has the name alone, without signing it again', () => {
    const { run } = tools({ CFBundleName: 'KaiRos', CFBundleDisplayName: 'KaiRos' });

    expect(renameDevApp({ appPath: APP, appName: 'KaiRos', platform: 'darwin', run })).toBe('unchanged');
    expect(run.mock.calls.map(([, args]) => args[0])).toEqual(['-extract', '-extract']);
  });

  it('does nothing outside macOS, where the menu bar does not come from a bundle', () => {
    const { run } = tools({});

    expect(renameDevApp({ appPath: APP, appName: 'KaiRos', platform: 'linux', run })).toBe('skipped');
    expect(run).not.toHaveBeenCalled();
  });
});
