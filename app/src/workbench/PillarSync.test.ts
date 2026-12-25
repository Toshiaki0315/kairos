import { describe, expect, it, vi } from 'vitest';
import { FakeRosClient } from '../ros/testing/FakeRosClient';
import { ServiceConnectionLostError } from '../ros/types';
import { PillarSync } from './PillarSync';

const pillar = (x: number) => ({ x, y: 0, radius: 0.25 });
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('PillarSync when the connection ends during a change', () => {
  it('says so, drops the change that waited, and sends and reads again afterwards', async () => {
    const client = new FakeRosClient();
    const onError = vi.fn();
    const sync = new PillarSync(client, vi.fn(), onError);
    let lose!: () => void;
    client.setParameter.mockImplementationOnce(
      () => new Promise((_, reject) => (lose = () => reject(new ServiceConnectionLostError('/world/set_parameters')))),
    );

    sync.change([pillar(1)]);
    sync.change([pillar(2)]);
    lose();
    await flush();

    expect(onError).toHaveBeenCalledWith('接続が切れました。/world/set_parameters の結果は受け取れません。');
    // Both would wait for the next connection, where /world may be a new one.
    expect(client.setParameter).toHaveBeenCalledTimes(1);
    expect(client.getParameter).not.toHaveBeenCalled();

    await sync.read();
    expect(client.getParameter).toHaveBeenCalledTimes(1);
    sync.change([pillar(3)]);
    expect(client.setParameter).toHaveBeenLastCalledWith('/world', 'pillars', ['3.00, 0.00, 0.25']);
  });
});
