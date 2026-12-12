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
      '/safety_controller:sensor_timeout': 0.3,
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

    expect((await readConditions(fake, NODES, 'rover')).conditions).toEqual([
      ['停止距離', '42 cm'],
      ['有効時間', '0.3 秒'],
      ['加速の限界', '0.5 m/s²'],
      ['front', '遅れ 0.2 秒・ノイズ 2 cm'],
      ['top', '遅れなし・ノイズなし'],
      ['柱', '(1.50, 0.00, 0.25)'],
    ]);
  });

  it('says so when the controller is off or not there, and when there is no limit and no pillar', async () => {
    const fake = client({ '/safety_controller:enabled': false, '/diff_drives/rover:max_acceleration': 0, '/world:pillars': [] });
    const nodes = ['/diff_drives/rover', '/safety_controller', '/world'];

    expect((await readConditions(fake, nodes, 'rover')).conditions).toEqual([
      ['安全制御', 'なし'],
      ['加速の限界', 'なし'],
      ['柱', 'なし'],
    ]);
    expect((await readConditions(fake, ['/diff_drives/rover', '/world'], 'rover')).conditions[0]).toEqual(['安全制御', 'なし']);
  });

  it('tells that one silent sensor stops the base, only when it does', async () => {
    const read = async (stops: boolean) =>
      (await readConditions(client({ '/safety_controller:stop_on_silence': stops, '/world:pillars': [] }), NODES, 'rover')).conditions;

    expect((await read(true))[2]).toEqual(['1 つでも途切れたら', '止める']);
    expect((await read(false)).map(([name]) => name)).not.toContain('1 つでも途切れたら');
  });

  const dropout = (node: string, share: number, duration: number, reading: string, mount = 'rover') => ({
    [`${node}:mount`]: mount,
    [`${node}:dropout`]: share,
    [`${node}:dropout_duration`]: duration,
    [`${node}:dropout_reading`]: reading,
  });

  it('tells how much each sensor loses, in gaps of how long, and what comes instead', async () => {
    const fake = client({
      ...dropout('/ultrasonics/front', 0.3, 1, 'none'),
      ...dropout('/lidars/top', 0.07, 0, 'clear'),
      '/world:pillars': [],
    });

    const { conditions } = await readConditions(fake, NODES, 'rover');

    expect(conditions).toContainEqual(['front', '遅れなし・ノイズなし・欠測 30%（1 秒ずつ、届かない）']);
    expect(conditions).toContainEqual(['top', '遅れなし・ノイズなし・欠測 7%（1 回分ずつ、何もないと読む）']);
  });

  it('tells how long the sensors on the base can be silent at a time', async () => {
    const silence = async (values: Record<string, number | string>) =>
      (await readConditions(client({ ...values, '/world:pillars': [] }), NODES, 'rover')).silence;

    expect(await silence({ ...dropout('/ultrasonics/front', 0.1, 0.5, 'none'), ...dropout('/lidars/top', 0.1, 2, 'none') })).toBe(2);
    // Loses nothing, sends something all the same, or is on no base.
    expect(await silence(dropout('/ultrasonics/front', 0, 2, 'none'))).toBe(0);
    expect(await silence(dropout('/ultrasonics/front', 0.1, 2, 'clear'))).toBe(0);
    expect(await silence(dropout('/ultrasonics/front', 0.1, 2, 'none', ''))).toBe(0);
  });

  it('tells the same as numbers, for the missions', async () => {
    const fake = client({
      '/safety_controller:threshold': 42,
      '/diff_drives/rover:max_acceleration': 0.5,
      '/ultrasonics/front:delay': 0.2,
      ...dropout('/ultrasonics/front', 0.3, 1, 'none'),
      ...dropout('/lidars/top', 0, 0, 'clear'),
      '/world:pillars': [],
    });

    expect((await readConditions(fake, NODES, 'rover')).facts).toEqual({
      threshold: 42,
      maxAcceleration: 0.5,
      sensors: [
        { kind: 'ultrasonic', name: 'front', delay: 0.2, dropout: 0.3, dropoutDuration: 1, isSilent: true },
        { kind: 'lidar', name: 'top', delay: 0, dropout: 0, dropoutDuration: 0, isSilent: false },
      ],
    });
    fake.params.set('/safety_controller:enabled', false);
    expect((await readConditions(fake, NODES, 'rover')).facts.threshold).toBeNull();
  });

  it('takes a controller or sensor that does not answer for gone, as the graph still has it for a moment', async () => {
    const fake = client({ '/diff_drives/rover:max_acceleration': 0, '/world:pillars': [] });
    const read = fake.getParameter.getMockImplementation()!;
    fake.getParameter.mockImplementation(async (node, name) => {
      if (['/safety_controller', '/ultrasonics/front'].includes(node)) throw new Error(`${node}/get_parameters does not exist`);
      return read(node, name);
    });

    const { conditions } = await readConditions(fake, NODES, 'rover');

    expect(conditions.map(([name]) => name)).toEqual(['安全制御', '加速の限界', '柱']);
  });

  it('fails when the base does not answer, as there is nothing to try without it', async () => {
    const fake = client({});
    fake.getParameter.mockRejectedValue(new Error('gone'));

    await expect(readConditions(fake, NODES, 'rover')).rejects.toThrow('gone');
  });
});
