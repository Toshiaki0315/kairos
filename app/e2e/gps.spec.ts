import { expect, test } from './fixtures';

// A GPS receiver sends sensor_msgs/NavSatFix: its status, its position and how sure it is.

test('a GPS sends where it is, and how sure it is depends on its fix', async ({ kairos }) => {
  await kairos.addDevice('gps', 'roof');
  const card = kairos.gps('roof');
  const status = card.getByTestId('gps-status-roof');
  const position = card.getByTestId('gps-position-roof');
  const certainty = card.getByTestId('gps-certainty-roof');
  await expect(kairos.graph).toContainText('/gps/roof/fix');
  await expect(kairos.graph).toContainText('sensor_msgs/msg/NavSatFix');

  // A plain fix near Tokyo Station, good to about 3 m.
  await expect(status).toHaveText('単独測位（FIX）・衛星 GPS');
  await expect(position).toHaveText('緯度 35.681236°・経度 139.767125°・高度 40.0 m');
  await expect(certainty).toContainText('水平 ±3.00 m・垂直 ±5.00 m（DIAGONAL_KNOWN）');
  await expect(certainty).toContainText('roof_gps');

  await kairos.label('GPS roof の緯度').fill('34.702485');
  await kairos.label('GPS roof の経度').fill('135.495951');
  await kairos.button('位置を設定').click();
  await expect(position).toHaveText('緯度 34.702485°・経度 135.495951°・高度 40.0 m');

  await kairos.label('GPS roof の測位の状態').selectOption('gbas');
  await expect(status).toHaveText('地上局からの補強つき（GBAS_FIX）・衛星 GPS');
  await expect(certainty).toContainText('水平 ±0.02 m・垂直 ±0.05 m');

  // Without a fix the position is NaN, which rosbridge sends as null.
  await kairos.label('GPS roof の測位の状態').selectOption('no_fix');
  await expect(status).toHaveText('測位できていない（NO_FIX）・衛星 GPS');
  await expect(position).toHaveText('位置なし（NaN → null）');
  await expect(certainty).toContainText('分からない（UNKNOWN）');
});
