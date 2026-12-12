import { expect, test } from './fixtures';

// Every page the window shows gets window.kairos, which runs commands in the ROS 2 container:
// the window must stay on the app's own page.

test('the window does not leave the app, and opens no other window', async ({ kairos }) => {
  const appUrl = kairos.page.url();

  await kairos.page.evaluate(() => {
    window.location.href = 'https://example.com/';
  });
  const opened = await kairos.page.evaluate(() => window.open('https://example.com/') === null);

  // A navigation the window refuses leaves no trace: give it the time one would take to start.
  await kairos.page.waitForTimeout(500);
  expect(kairos.page.url()).toBe(appUrl);
  expect(opened).toBe(true);
  // Playwright keeps waiting for the navigation the window refused, so the page is read directly.
  const still = await kairos.page.evaluate(() => ({
    controller: document.querySelector('[aria-label="安全制御"]') !== null,
    api: typeof (window as { kairos?: unknown }).kairos,
  }));
  expect(still).toEqual({ controller: true, api: 'object' });
});
