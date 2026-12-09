// Renders build/icon.svg to the 1024 x 1024 build/icon.png that electron-builder turns into
// KaiRos.app's icon. Uses Electron's own Chromium, so no image tool needs to be installed.
// Run from app/: npm run icon
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow } from 'electron';

const SIZE = 1024;
const buildDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'build');
const svg = readFileSync(path.join(buildDir, 'icon.svg'));
const html = `<!DOCTYPE html><html><body style="margin:0;background:transparent">
<img id="icon" width="${SIZE}" height="${SIZE}" src="data:image/svg+xml;base64,${svg.toString('base64')}">
</body></html>`;

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: SIZE,
    height: SIZE,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    useContentSize: true,
    webPreferences: { offscreen: true },
  });
  await win.loadURL(`data:text/html;base64,${Buffer.from(html).toString('base64')}`);
  await win.webContents.executeJavaScript('document.getElementById("icon").decode()');
  let image = await win.webContents.capturePage({ x: 0, y: 0, width: SIZE, height: SIZE });
  if (image.getSize().width !== SIZE) image = image.resize({ width: SIZE, height: SIZE, quality: 'best' });
  writeFileSync(path.join(buildDir, 'icon.png'), image.toPNG());
  console.log(`wrote build/icon.png (${image.getSize().width} x ${image.getSize().height})`);
  app.quit();
});
