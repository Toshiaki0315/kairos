import { describe, expect, it } from 'vitest';
import { FakeRosClient } from '../ros/testing/FakeRosClient';
import { serveGraph } from '../ros/testing/serveGraph';
import { changedConditions } from './trial';
import { readConditions } from './trialConditions';

const INPUT = '/diff_drives/rover/cmd_vel';
const DEVICES = { '/diff_drives/rover': [], '/lidars/top': [], '/ultrasonics/front': [], '/ultrasonics/loose': [], '/world': [] };
const NODES = { ...DEVICES, '/safety_controller': [INPUT] };

function client(values: Record<string, number | string | boolean | string[]>, nodes: Record<string, string[]> = NODES) {
  const fake = new FakeRosClient();
  serveGraph(fake, nodes);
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

    expect((await readConditions(fake, 'rover')).conditions).toEqual([
      ['制御', '安全制御'],
      ['停止距離', '42 cm'],
      ['有効時間', '0.3 秒'],
      ['加速の限界', '0.5 m/s²'],
      ['超音波 front', '遅れ 0.2 秒・ノイズ 2 cm'],
      ['LiDAR top', '遅れなし・ノイズなし'],
      ['柱', '(1.50, 0.00, 0.25)'],
    ]);
  });

  it('says so when the controller is off, and when there is no limit and no pillar', async () => {
    const fake = client({ '/safety_controller:enabled': false, '/diff_drives/rover:max_acceleration': 0, '/world:pillars': [] }, {
      '/diff_drives/rover': [],
      '/safety_controller': [INPUT],
      '/world': [],
    });

    expect((await readConditions(fake, 'rover')).conditions).toEqual([
      ['制御', '安全制御（無効）'],
      ['加速の限界', 'なし'],
      ['柱', 'なし'],
    ]);
  });

  it('names what drives the base when that is not the safety controller, whose values then do not count', async () => {
    const fake = client({ '/safety_controller:threshold': 42, '/world:pillars': [] }, { ...DEVICES, '/my_stopper': [INPUT], '/safety_controller': ['/motors/main/cmd_vel'] });

    const { conditions, facts, drivers } = await readConditions(fake, 'rover');

    expect(conditions[0]).toEqual(['制御', '/my_stopper']);
    expect(conditions.map(([name]) => name)).not.toContain('停止距離');
    expect(facts.threshold).toBeNull();
    expect(drivers).toEqual(['/my_stopper']);
  });

  it('tells when nobody or more than one drives it, also from this window', async () => {
    const read = (nodes: Record<string, string[]>) => readConditions(client({ '/world:pillars': [] }, { ...DEVICES, ...nodes }), 'rover');

    expect((await read({})).drivers).toEqual([]);
    expect((await read({})).conditions[0]).toEqual(['制御', 'なし']);
    const mixed = await read({ '/safety_controller': [INPUT], '/rosbridge_websocket': [INPUT] });
    expect(mixed.drivers).toEqual(['/rosbridge_websocket', '/safety_controller']);
    expect(mixed.conditions[0]).toEqual(['制御', 'この画面のスライダーか「トピック送信」・安全制御']);
  });

  it('takes a base driven from the command line for one that is driven', async () => {
    const fake = client({ '/world:pillars': [] }, { ...DEVICES, '/_ros2cli_4711': [INPUT] });

    expect(await readConditions(fake, 'rover')).toMatchObject({ drivers: ['/_ros2cli_4711'], conditions: expect.arrayContaining([['制御', 'ros2 コマンド']]) });
  });

  it('looks at the topic the base listens to now', async () => {
    const fake = client({ '/diff_drives/rover:topic': '/teleop', '/world:pillars': [] }, { ...DEVICES, '/safety_controller': [INPUT], '/my_stopper': ['/teleop'] });

    expect(await readConditions(fake, 'rover')).toMatchObject({ input: '/teleop', drivers: ['/my_stopper'] });
    fake.params.set('/diff_drives/rover:topic', '~/cmd_vel');
    expect(await readConditions(fake, 'rover')).toMatchObject({ input: INPUT, drivers: ['/safety_controller'] });
  });

  it('tells that one silent sensor stops the base, only when it does', async () => {
    const read = async (stops: boolean) =>
      (await readConditions(client({ '/safety_controller:stop_on_silence': stops, '/world:pillars': [] }), 'rover')).conditions;

    expect((await read(true))[3]).toEqual(['1 つでも途切れたら', '止める']);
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

    const { conditions } = await readConditions(fake, 'rover');

    expect(conditions).toContainEqual(['超音波 front', '遅れなし・ノイズなし・欠測 30%（1 秒ずつ、届かない）']);
    expect(conditions).toContainEqual(['LiDAR top', '遅れなし・ノイズなし・欠測 7%（1 回分ずつ、何もないと読む）']);
  });

  it('tells an ultrasonic and a LiDAR of the same name apart, so that a change to either is noticed', async () => {
    const values = {
      '/ultrasonics/front:mount': 'rover',
      '/ultrasonics/front:delay': 0,
      '/lidars/front:mount': 'rover',
      '/lidars/front:delay': 0,
      '/world:pillars': [],
    };
    const nodes = { '/diff_drives/rover': [], '/ultrasonics/front': [], '/lidars/front': [], '/world': [] };
    const read = async (changed: Record<string, number>) =>
      (await readConditions(client({ ...values, ...changed }, nodes), 'rover')).conditions;
    const before = await read({});

    expect(changedConditions(before, await read({}))).toEqual([]);
    expect(changedConditions(before, await read({ '/ultrasonics/front:delay': 0.5 }))).toEqual(['超音波 front']);
    expect(changedConditions(before, await read({ '/lidars/front:delay': 0.5 }))).toEqual(['LiDAR front']);
  });

  it('tells how long the sensors on the base can be silent at a time', async () => {
    const silence = async (values: Record<string, number | string>) =>
      (await readConditions(client({ ...values, '/world:pillars': [] }), 'rover')).silence;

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

    expect((await readConditions(fake, 'rover')).facts).toEqual({
      threshold: 42,
      maxAcceleration: 0.5,
      sensors: [
        { kind: 'ultrasonic', name: 'front', delay: 0.2, dropout: 0.3, dropoutDuration: 1, isSilent: true },
        { kind: 'lidar', name: 'top', delay: 0, dropout: 0, dropoutDuration: 0, isSilent: false },
      ],
    });
    fake.params.set('/safety_controller:enabled', false);
    expect((await readConditions(fake, 'rover')).facts.threshold).toBeNull();
  });

  it('takes a controller or sensor that does not answer for gone, as the graph still has it for a moment', async () => {
    const fake = client({ '/diff_drives/rover:max_acceleration': 0, '/world:pillars': [] });
    const read = fake.getParameter.getMockImplementation()!;
    fake.getParameter.mockImplementation(async (node, name) => {
      if (['/safety_controller', '/ultrasonics/front'].includes(node)) throw new Error(`${node}/get_parameters does not exist`);
      return read(node, name);
    });

    const { conditions } = await readConditions(fake, 'rover');

    expect(conditions.map(([name]) => name)).toEqual(['制御', '加速の限界', '柱']);
  });

  it('fails when the base does not answer, as there is nothing to try without it', async () => {
    const fake = client({});
    fake.getParameter.mockRejectedValue(new Error('gone'));

    await expect(readConditions(fake, 'rover')).rejects.toThrow('gone');
  });
});
