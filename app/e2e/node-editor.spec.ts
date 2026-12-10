import { expect, test } from './fixtures';

// The node editor tab: Python written in the app runs as a real node in the ROS 2 container.

test('the starter node runs, appears in the graph, and goes away when it is stopped', async ({ kairos }) => {
  const panel = await kairos.openTab('ノード作成');
  const output = panel.getByRole('log', { name: 'ノードの出力' });

  await panel.getByRole('button', { name: '実行', exact: true }).click();
  await expect(output).toContainText('[my_node を起動しました]');
  await expect(output).toContainText('送信: 2.0', { timeout: 15_000 });
  await expect(kairos.graph).toContainText('/my_node/value');

  await panel.getByRole('button', { name: '停止', exact: true }).click();
  await expect(output).toContainText('[停止しました]');
  // A clean stop: the node ends without a traceback.
  await expect(output).not.toContainText('Traceback');
  await expect(kairos.graph).not.toContainText('/my_node/value', { timeout: 15_000 });
});

test('a node of one\'s own can read what a device publishes', async ({ kairos }) => {
  const panel = await kairos.openTab('ノード作成');
  const output = panel.getByRole('log', { name: 'ノードの出力' });
  await panel.getByRole('textbox', { name: 'ノードの名前' }).fill('listener');
  await panel.getByRole('textbox', { name: 'コード' }).fill(`import rclpy
from rclpy.node import Node
from std_msgs.msg import Float32

rclpy.init()
node = Node('listener')
node.create_subscription(Float32, '/sensors/front/distance', lambda m: print(f'距離 {m.data:.0f} cm'), 10)
try:
    rclpy.spin(node)
except BaseException:
    pass
`);

  await panel.getByRole('button', { name: '実行', exact: true }).click();
  await expect(output).toContainText('距離 50 cm', { timeout: 15_000 });

  await kairos.setRange('距離センサー front', 30);
  await expect(output).toContainText('距離 30 cm');

  await panel.getByRole('button', { name: '停止', exact: true }).click();
  await expect(output).toContainText('[停止しました]');
});

test('a node that fails shows its traceback and exit code', async ({ kairos }) => {
  const panel = await kairos.openTab('ノード作成');
  const output = panel.getByRole('log', { name: 'ノードの出力' });
  await panel.getByRole('textbox', { name: 'コード' }).fill('print("before")\nraise ValueError("boom")\n');

  await panel.getByRole('button', { name: '実行', exact: true }).click();

  await expect(output).toContainText('before');
  await expect(output).toContainText('ValueError: boom');
  await expect(output).toContainText('/tmp/kairos_nodes/my_node.py", line 2');
  await expect(output).toContainText('[終了コード 1]');
});
