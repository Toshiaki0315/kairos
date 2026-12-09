import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const APP_DIR = path.resolve(__dirname, '..');
const ICON_PNG = path.join(APP_DIR, 'build/icon.png');
const ICON_SVG = path.join(APP_DIR, 'build/icon.svg');
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Width and height from a PNG's IHDR chunk, which always comes first. */
function pngSize(file: string): { width: number; height: number } {
  const bytes = readFileSync(file);
  expect(bytes.subarray(0, 8).equals(PNG_SIGNATURE)).toBe(true);
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

describe('app icon', () => {
  it('has an SVG source drawn on a 1024 x 1024 canvas', () => {
    expect(existsSync(ICON_SVG)).toBe(true);
    expect(readFileSync(ICON_SVG, 'utf8')).toMatch(/viewBox="0 0 1024 1024"/);
  });

  it('has a 1024 x 1024 PNG rendered from it, the size electron-builder needs for a macOS icon', () => {
    expect(existsSync(ICON_PNG)).toBe(true);
    expect(pngSize(ICON_PNG)).toEqual({ width: 1024, height: 1024 });
  });

  it('is the icon electron-builder puts into KaiRos.app', () => {
    const pkg = JSON.parse(readFileSync(path.join(APP_DIR, 'package.json'), 'utf8'));
    expect(pkg.build.mac.icon).toBe('build/icon.png');
  });
});
