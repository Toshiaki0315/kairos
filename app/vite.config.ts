/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import electron from 'vite-plugin-electron/simple';

const isTest = process.env.VITEST === 'true';

export default defineConfig({
  base: './',
  plugins: [
    react(),
    // The Electron plugin spawns the app in dev mode, so keep it out of Vitest runs.
    ...(isTest
      ? []
      : [
          electron({
            main: { entry: 'electron/main.ts' },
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
