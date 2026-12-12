/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import electron from 'vite-plugin-electron/simple';
import { createDevRestarter, type DevApp } from './electron/devRestart';

const isTest = process.env.VITEST === 'true';

// Tells the running app about a restart first, so that it leaves the ROS 2 stack running.
// The plugin keeps the Electron process it started in process.electronApp.
const restartApp = createDevRestarter(() => (process as { electronApp?: DevApp }).electronApp);

export default defineConfig({
  base: './',
  plugins: [
    react(),
    // The Electron plugin spawns the app in dev mode, so keep it out of Vitest runs.
    ...(isTest
      ? []
      : [
          electron({
            main: { entry: 'electron/main.ts', onstart: ({ startup }) => restartApp(() => startup()) },
            preload: { input: 'electron/preload.ts' },
          }),
        ]),
  ],
  test: {
    globals: true,
    environment: 'node',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}', 'electron/**/*.test.ts', 'scripts/**/*.test.ts'],
  },
});
