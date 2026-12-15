import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const { build } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
  build: { electronFuses?: Record<string, boolean> };
};

describe('the build of KaiRos.app', () => {
  it('switches off the ways to run other code as the app', () => {
    // Left on, any program on the Mac can start KaiRos.app as a plain Node.js (ELECTRON_RUN_AS_NODE),
    // load a script into it (NODE_OPTIONS) or attach a debugger to it (--inspect).
    expect(build.electronFuses).toMatchObject({
      runAsNode: false,
      enableNodeOptionsEnvironmentVariable: false,
      enableNodeCliInspectArguments: false,
    });
  });

  it('runs only the code packed into the app, and only as it was packed', () => {
    expect(build.electronFuses).toMatchObject({
      onlyLoadAppFromAsar: true,
      enableEmbeddedAsarIntegrityValidation: true,
    });
  });
});
