import { deviceNode, devicesFromGraph, hasSafetyController, SAFETY_CONTROLLER_DEVICE, WORLD_NODE } from '../ros/devices';
import type { RosClient } from '../ros/types';
import type { Condition } from './trial';

/**
 * Reads from the nodes what decides where `base` stops, so that trials can be told apart later.
 * The graph has a controller or sensor that was just stopped for a moment more; one that does
 * not answer is taken for gone.
 */
export async function readConditions(client: RosClient, nodes: readonly string[], base: string): Promise<Condition[]> {
  const { ultrasonics, lidars } = devicesFromGraph(nodes);
  const number = async (node: string, name: string) => {
    const value = await client.getParameter(node, name);
    return typeof value === 'number' ? value : 0;
  };

  const controller = async (): Promise<Condition> => {
    const node = `/${SAFETY_CONTROLLER_DEVICE}`;
    const none: Condition = ['安全制御', 'なし'];
    if (!hasSafetyController([...nodes])) return none;
    try {
      const [enabled, threshold] = await Promise.all([client.getParameter(node, 'enabled'), number(node, 'threshold')]);
      return enabled === false ? none : ['停止距離', `${threshold} cm`];
    } catch {
      return none;
    }
  };
  const limit = async (): Promise<Condition> => {
    const value = await number(deviceNode('diff_drive', base), 'max_acceleration');
    return ['加速の限界', value > 0 ? `${value} m/s²` : 'なし'];
  };
  const sensor = async (kind: 'ultrasonic' | 'lidar', name: string): Promise<Condition | null> => {
    const node = deviceNode(kind, name);
    if ((await client.getParameter(node, 'mount')) !== base) return null;
    const [delay, noise] = await Promise.all([number(node, 'delay'), number(node, 'noise')]);
    const noiseCm = Math.round(noise * 1000) / 10;
    return [name, `${delay > 0 ? `遅れ ${delay} 秒` : '遅れなし'}・${noise > 0 ? `ノイズ ${noiseCm} cm` : 'ノイズなし'}`];
  };
  const pillars = async (): Promise<Condition> => {
    const value = await client.getParameter(WORLD_NODE, 'pillars');
    return ['柱', Array.isArray(value) && value.length > 0 ? value.map((text) => `(${text})`).join(' ') : 'なし'];
  };

  const read = await Promise.all([
    controller(),
    limit(),
    ...ultrasonics.map((name) => sensor('ultrasonic', name).catch(() => null)),
    ...lidars.map((name) => sensor('lidar', name).catch(() => null)),
    pillars(),
  ]);
  return read.filter((condition) => condition !== null);
}
