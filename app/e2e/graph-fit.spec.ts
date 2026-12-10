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
