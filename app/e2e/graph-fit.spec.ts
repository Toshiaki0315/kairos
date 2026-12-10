import { expect, test } from './fixtures';

// The graph keeps all of itself in view when devices come and go.

test('the whole graph stays in view after devices are added', async ({ kairos }) => {
  await kairos.addDevice('switch', 'door');
  await kairos.addDevice('led', 'desk');
  await expect(kairos.graph).toContainText('/leds/desk/on');
  await expect(kairos.graph).toContainText('/switches/door/pressed');

  await expect(async () => {
    const area = (await kairos.graph.boundingBox())!;
    const boxes = await Promise.all(
      (await kairos.graph.locator('.react-flow__node').all()).map(async (node) => (await node.boundingBox())!),
    );
    expect(boxes.length).toBeGreaterThan(8);
    for (const box of boxes) {
      expect(box.x).toBeGreaterThanOrEqual(area.x);
      expect(box.x + box.width).toBeLessThanOrEqual(area.x + area.width);
      expect(box.y).toBeGreaterThanOrEqual(area.y);
      expect(box.y + box.height).toBeLessThanOrEqual(area.y + area.height);
    }
  }).toPass({ timeout: 5_000 });
});

test('the buttons in the graph zoom it, show it at its real size and show all of it again', async ({ kairos }) => {
  await kairos.addDevice('switch', 'door');
  await kairos.addDevice('led', 'desk');
  await expect(kairos.graph).toContainText('/leds/desk/on');
  const zoom = kairos.graph.getByLabel('倍率');
  const percent = async () => Number((await zoom.textContent())!.replace('%', ''));
  const button = (name: string) => kairos.graph.getByRole('button', { name, exact: true });

  // A wide graph starts smaller than its real size, to fit.
  await expect.poll(percent).toBeLessThan(100);
  const fitted = await percent();

  await button('拡大').click();
  await expect.poll(percent).toBeGreaterThan(fitted);

  await button('等倍').click();
  await expect(zoom).toHaveText('100%');
  // At the real size the wide graph no longer fits, so some nodes are outside the pane.
  const area = (await kairos.graph.boundingBox())!;
  await expect(async () => {
    const boxes = await Promise.all(
      (await kairos.graph.locator('.react-flow__node').all()).map(async (node) => (await node.boundingBox())!),
    );
    expect(boxes.some((box) => box.x < area.x || box.x + box.width > area.x + area.width)).toBe(true);
  }).toPass({ timeout: 5_000 });

  await button('縮小').click();
  await expect.poll(percent).toBeLessThan(100);

  await button('全体表示').click();
  await expect.poll(percent).toBe(fitted);
});
