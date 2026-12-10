import { expect, test } from './fixtures';
import type { KaiRos } from './fixtures';

// Drawing a line in the graph rewires the device the line ends on.

/** Drags from the output handle of one card of the graph to the input handle of another. */
async function drawLine(kairos: KaiRos, fromId: string, toId: string): Promise<void> {
  const handle = (id: string, side: 'source' | 'target') =>
    kairos.graph.locator(`.react-flow__node[data-id="${id}"] .react-flow__handle.${side}`);
  const centre = async (id: string, side: 'source' | 'target') => {
    const box = (await handle(id, side).boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  await expect(handle(fromId, 'source')).toBeVisible();
  await expect(handle(toId, 'target')).toBeVisible();
  const from = await centre(fromId, 'source');
  const to = await centre(toId, 'target');
  const mouse = kairos.page.mouse;
  await mouse.move(from.x, from.y);
  await mouse.down();
  await mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 5 });
  await mouse.move(to.x, to.y, { steps: 5 });
  await mouse.up();
}

test('a line drawn from a switch topic to an LED wires the LED to the switch', async ({ kairos }) => {
  await kairos.addDevice('switch', 'door');
  await kairos.addDevice('led', 'desk');
  await expect(kairos.graph).toContainText('/leds/desk/on');

  await drawLine(kairos, 'topic:/switches/door/pressed', 'node:/leds/desk');

  await expect(kairos.graph.getByRole('status')).toContainText('/switches/door/pressed → /leds/desk');
  await expect(kairos.graph).not.toContainText('/leds/desk/on');
  // The card follows the line.
  await expect(kairos.led('desk')).toContainText('/switches/door/pressed');
  await kairos.button('スイッチ door を押す').click();
  await expect(kairos.led('desk').getByTestId('led-state')).toHaveText('点灯');
});

test('a line between topics of different message types is refused, with the reason', async ({ kairos }) => {
  await kairos.addDevice('led', 'desk');
  await expect(kairos.graph).toContainText('/leds/desk/on');

  await drawLine(kairos, 'topic:/sensors/front/distance', 'node:/leds/desk');

  await expect(kairos.graph.getByRole('alert')).toContainText('型が合いません');
  await expect(kairos.graph).toContainText('/leds/desk/on');
});
