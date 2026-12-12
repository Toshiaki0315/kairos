/**
 * Keeps the window on the app's own page. Every page the window shows gets the preload's
 * window.kairos, which runs commands and nodes in the ROS 2 container, so no other page may be
 * shown: not one a dropped link or a script would navigate to, nor one in a new window.
 */

/** The parts of Electron's WebContents this module uses. */
export interface GuardedContents {
  on(event: 'will-navigate' | 'will-redirect', listener: (event: { preventDefault(): void }, url: string) => void): void;
  setWindowOpenHandler(handler: (details: { url: string }) => { action: 'deny' }): void;
  session: {
    setPermissionRequestHandler(
      handler: (contents: unknown, permission: string, callback: (granted: boolean) => void) => void,
    ): void;
    setPermissionCheckHandler(handler: (contents: unknown, permission: string) => boolean): void;
  };
}

function parse(url: string): URL | null {
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

/**
 * Whether `url` is the app's page `appUrl`: the same file for the built app, or any page of the
 * same origin for Vite's dev server.
 */
export function isAppUrl(url: string, appUrl: string): boolean {
  const target = parse(url);
  const app = parse(appUrl);
  if (!target || !app) return false;
  if (app.protocol === 'file:') return target.protocol === 'file:' && target.pathname === app.pathname;
  return target.origin === app.origin;
}

/** Whether an IPC message came from a frame showing the app's page. */
export function trustedSender(event: { senderFrame: { url: string } | null }, appUrl: string): boolean {
  return event.senderFrame !== null && isAppUrl(event.senderFrame.url, appUrl);
}

export function guardWindow(contents: GuardedContents, appUrl: string): void {
  const stayOnApp = (event: { preventDefault(): void }, url: string) => {
    if (!isAppUrl(url, appUrl)) event.preventDefault();
  };
  contents.on('will-navigate', stayOnApp);
  contents.on('will-redirect', stayOnApp);
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  // The app needs no camera, microphone, location, notifications or the like.
  contents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  contents.session.setPermissionCheckHandler(() => false);
}
