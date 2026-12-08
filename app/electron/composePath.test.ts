import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { resolveComposePath } from './composePath';

describe('resolveComposePath', () => {
  it('uses the bundled docker directory in Resources when packaged', () => {
    expect(
      resolveComposePath({ isPackaged: true, appPath: '/x/app.asar', resourcesPath: '/x/Resources' }),
    ).toBe(path.join('/x/Resources', 'docker', 'docker-compose.yml'));
  });

  it('uses the repository docker directory next to app/ in development', () => {
    expect(
      resolveComposePath({ isPackaged: false, appPath: '/repo/app', resourcesPath: '/ignored' }),
    ).toBe(path.join('/repo', 'docker', 'docker-compose.yml'));
  });
});
