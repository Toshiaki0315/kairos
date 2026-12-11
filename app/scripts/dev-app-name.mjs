// Names the Electron.app that `make dev` runs after the app, so the macOS menu bar says KaiRos
// rather than Electron. The built KaiRos.app gets its name from electron-builder (productName);
// in development macOS reads it from node_modules/electron's own bundle, so that bundle's
// Info.plist is changed here and the bundle signed again, ad hoc. `npm ci` puts it back, and
// the next `make dev` (npm's predev script) renames it again.
// Usage: node scripts/dev-app-name.mjs
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const NAME_KEYS = ['CFBundleName', 'CFBundleDisplayName'];

/**
 * Sets the names in the bundle's Info.plist to `appName` and signs the bundle again when one of
 * them differs. `run(command, args)` runs a command and returns what it prints.
 * Returns 'renamed', 'unchanged', or 'skipped' outside macOS.
 */
export function renameDevApp({ appPath, appName, platform, run }) {
  if (platform !== 'darwin') return 'skipped';
  const plist = path.join(appPath, 'Contents', 'Info.plist');
  const read = (key) => {
    try {
      return run('plutil', ['-extract', key, 'raw', '-o', '-', plist]).trim();
    } catch {
      return undefined;
    }
  };
  const stale = NAME_KEYS.filter((key) => read(key) !== appName);
  if (stale.length === 0) return 'unchanged';
  // -replace also adds a key that is missing.
  for (const key of stale) run('plutil', ['-replace', key, '-string', appName, plist]);
  // Changing Info.plist breaks the bundle's signature.
  run('codesign', ['--force', '--deep', '--sign', '-', appPath]);
  return 'renamed';
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const require = createRequire(import.meta.url);
  // The electron package exports the path of its binary: <bundle>/Contents/MacOS/Electron.
  const appPath = path.resolve(require('electron'), '..', '..', '..');
  const { build } = require('../package.json');
  const result = renameDevApp({
    appPath,
    appName: build.productName,
    platform: process.platform,
    run: (command, args) => execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }),
  });
  if (result === 'renamed') console.log(`Named ${appPath} ${build.productName} for the menu bar`);
}
