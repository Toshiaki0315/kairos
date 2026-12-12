import { describe, expect, it, vi } from 'vitest';
import { guardWindow, isAppUrl, trustedSender } from './windowSecurity';

// @vitest-environment node

const PACKAGED = 'file:///Applications/KaiRos.app/Contents/Resources/app.asar/dist/index.html';
const DEV = 'http://localhost:5173/';

describe('isAppUrl', () => {
  it('accepts the app\'s own page, also with a query or a hash', () => {
    expect(isAppUrl(PACKAGED, PACKAGED)).toBe(true);
    expect(isAppUrl(`${PACKAGED}#missions`, PACKAGED)).toBe(true);
    expect(isAppUrl(`${PACKAGED}?a=1`, PACKAGED)).toBe(true);
  });

  it('rejects any other file, even next to the app\'s page', () => {
    expect(isAppUrl('file:///Applications/KaiRos.app/Contents/Resources/app.asar/dist/other.html', PACKAGED)).toBe(false);
    expect(isAppUrl('file:///Users/someone/Downloads/page.html', PACKAGED)).toBe(false);
  });

  it('accepts any page of the dev server, and nothing else', () => {
    expect(isAppUrl('http://localhost:5173/', DEV)).toBe(true);
    expect(isAppUrl('http://localhost:5173/src/main.tsx', DEV)).toBe(true);
    expect(isAppUrl('http://localhost:5174/', DEV)).toBe(false);
    expect(isAppUrl('https://example.com/', DEV)).toBe(false);
  });

  it('rejects what is not a URL', () => {
    expect(isAppUrl('', PACKAGED)).toBe(false);
    expect(isAppUrl('not a url', PACKAGED)).toBe(false);
  });
});

describe('trustedSender', () => {
  it('trusts only a frame showing the app\'s page', () => {
    expect(trustedSender({ senderFrame: { url: PACKAGED } }, PACKAGED)).toBe(true);
    expect(trustedSender({ senderFrame: { url: 'https://example.com/' } }, PACKAGED)).toBe(false);
    // The frame is gone, for example after a reload.
    expect(trustedSender({ senderFrame: null }, PACKAGED)).toBe(false);
  });
});

function fakeContents() {
  const listeners = new Map<string, (event: { preventDefault(): void }, url: string) => void>();
  let openHandler: ((details: { url: string }) => { action: string }) | null = null;
  let permissionRequest: ((contents: unknown, permission: string, callback: (granted: boolean) => void) => void) | null =
    null;
  let permissionCheck: ((contents: unknown, permission: string) => boolean) | null = null;
  const contents = {
    on: (event: string, listener: (event: { preventDefault(): void }, url: string) => void) => {
      listeners.set(event, listener);
    },
    setWindowOpenHandler: (handler: (details: { url: string }) => { action: string }) => {
      openHandler = handler;
    },
    session: {
      setPermissionRequestHandler: (handler: typeof permissionRequest) => {
        permissionRequest = handler;
      },
      setPermissionCheckHandler: (handler: typeof permissionCheck) => {
        permissionCheck = handler;
      },
    },
  };
  const navigate = (event: string, url: string) => {
    const preventDefault = vi.fn();
    listeners.get(event)!({ preventDefault }, url);
    return preventDefault.mock.calls.length > 0;
  };
  return {
    contents,
    /** Whether the window refused to go to `url`. */
    refuses: (url: string) => navigate('will-navigate', url),
    refusesRedirect: (url: string) => navigate('will-redirect', url),
    open: (url: string) => openHandler!({ url }),
    request: (permission: string) => {
      let granted: boolean | null = null;
      permissionRequest!(null, permission, (g) => (granted = g));
      return granted;
    },
    check: (permission: string) => permissionCheck!(null, permission),
  };
}

describe('guardWindow', () => {
  it('keeps the window on the app: a dropped link or a script cannot take it to another page', () => {
    // Any page the window shows gets the preload's window.kairos, which runs commands in the container.
    const fake = fakeContents();
    guardWindow(fake.contents, PACKAGED);

    expect(fake.refuses('https://example.com/')).toBe(true);
    expect(fake.refuses('file:///Users/someone/Downloads/page.html')).toBe(true);
    expect(fake.refusesRedirect('https://example.com/')).toBe(true);
    // Reloading the app's own page still works.
    expect(fake.refuses(PACKAGED)).toBe(false);
  });

  it('opens no other window', () => {
    const fake = fakeContents();
    guardWindow(fake.contents, PACKAGED);

    expect(fake.open('https://example.com/')).toEqual({ action: 'deny' });
    expect(fake.open(PACKAGED)).toEqual({ action: 'deny' });
  });

  it('grants no permission: the app uses none of the camera, the microphone, the location or notifications', () => {
    const fake = fakeContents();
    guardWindow(fake.contents, PACKAGED);

    for (const permission of ['media', 'geolocation', 'notifications', 'clipboard-read', 'openExternal']) {
      expect(fake.request(permission)).toBe(false);
      expect(fake.check(permission)).toBe(false);
    }
  });
});
