import path from 'node:path';

export interface ComposePathContext {
  isPackaged: boolean;
  /** app.getAppPath(): the app/ directory in development. */
  appPath: string;
  /** process.resourcesPath: where electron-builder places extraResources. */
  resourcesPath: string;
}

export function resolveComposePath({ isPackaged, appPath, resourcesPath }: ComposePathContext): string {
  const dockerDir = isPackaged ? path.join(resourcesPath, 'docker') : path.join(appPath, '..', 'docker');
  return path.join(dockerDir, 'docker-compose.yml');
}
