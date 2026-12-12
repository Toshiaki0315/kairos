import { describe, expect, it } from 'vitest';
import { FakeRosClient } from '../ros/testing/FakeRosClient';
import { readConditions } from './trialConditions';

const NODES = ['/diff_drives/rover', '/lidars/top', '/safety_controller', '/ultrasonics/front', '/ultrasonics/loose', '/world'];

function client(values: Record<string, number | string | boolean | string[]>) {
  const fake = new FakeRosClient();
  for (const [key, value] of Object.entries(values)) fake.params.set(key, value);
  return fake;
}

describe('readConditions', () => {
  it('reads what decides where the base stops: the controller, the base, the sensors on it, the pillars', async () => {
    const fake = client({
      '/safety_controller:enabled': true,
      '/safety_controller:threshold': 42,
      '/diff_drives/rover:max_acceleration': 0.5,
      '/ultrasonics/front:mount': 'rover',
      '/ultrasonics/front:delay': 0.2,
      '/ultrasonics/front:noise': 0.02,
      '/lidars/top:mount': 'rover',
      '/lidars/top:delay': 0,
      '/lidars/top:noise': 0,
      '/ultrasonics/loose:mount': '',
      '/ultrasonics/loose:delay': 0.7,
      '/world:pillars': ['1.50, 0.00, 0.25'],
    });

    expect(await readConditions(fake, NODES, 'rover')).toEqual([
      ['停止距離', '42 cm'],
      ['加速の限界', '0.5 m/s²'],
      ['front', '遅れ 0.2 秒・ノイズ 2 cm'],
      ['top', '遅れなし・ノイズなし'],
      ['柱', '(1.50, 0.00, 0.25)'],
    ]);
  });

  it('says so when the controller is off or not there, and when there is no limit and no pillar', async () => {
    const fake = client({ '/safety_controller:enabled': false, '/diff_drives/rover:max_acceleration': 0, '/world:pillars': [] });
    const nodes = ['/diff_drives/rover', '/safety_controller', '/world'];

    expect(await readConditions(fake, nodes, 'rover')).toEqual([
      ['安全制御', 'なし'],
      ['加速の限界', 'なし'],
      ['柱', 'なし'],
    ]);
    expect((await readConditions(fake, ['/diff_drives/rover', '/world'], 'rover'))[0]).toEqual(['安全制御', 'なし']);
  });

  it('takes a controller or sensor that does not answer for gone, as the graph still has it for a moment', async () => {
    const fake = client({ '/diff_drives/rover:max_acceleration': 0, '/world:pillars': [] });
    const read = fake.getParameter.getMockImplementation()!;
    fake.getParameter.mockImplementation(async (node, name) => {
      if (['/safety_controller', '/ultrasonics/front'].includes(node)) throw new Error(`${node}/get_parameters does not exist`);
      return read(node, name);
    });

    const conditions = await readConditions(fake, NODES, 'rover');

    expect(conditions.map(([name]) => name)).toEqual(['安全制御', '加速の限界', '柱']);
  });

  it('fails when the base does not answer, as there is nothing to try without it', async () => {
    const fake = client({});
    fake.getParameter.mockRejectedValue(new Error('gone'));

    await expect(readConditions(fake, NODES, 'rover')).rejects.toThrow('gone');
  });
});
