import { deviceNode, devicesFromGraph, hasSafetyController, SAFETY_CONTROLLER_DEVICE, WORLD_NODE } from '../ros/devices';
import type { RosClient } from '../ros/types';
import type { Condition } from './trial';

export interface TrialConditions {
  /** To go with the results, and to notice when something is set differently. */
  conditions: Condition[];
  /** How long (s) the sensors on the base can be silent at a time; a base that waits has not stopped. */
  silence: number;
}

/**
 * Reads from the nodes what decides where `base` stops, so that trials can be told apart later.
 * The graph has a controller or sensor that was just stopped for a moment more; one that does
 * not answer is taken for gone.
 */
export async function readConditions(client: RosClient, nodes: readonly string[], base: string): Promise<TrialConditions> {
  const { ultrasonics, lidars } = devicesFromGraph(nodes);
  const number = async (node: string, name: string) => {
    const value = await client.getParameter(node, name);
    return typeof value === 'number' ? value : 0;
  };

  const controller = async (): Promise<Condition[]> => {
    const node = `/${SAFETY_CONTROLLER_DEVICE}`;
    const none: Condition[] = [['安全制御', 'なし']];
    if (!hasSafetyController([...nodes])) return none;
    try {
      const [enabled, threshold, timeout, stopsOnSilence] = await Promise.all([
        client.getParameter(node, 'enabled'),
        number(node, 'threshold'),
        number(node, 'sensor_timeout'),
        client.getParameter(node, 'stop_on_silence'),
      ]);
      if (enabled === false) return none;
      const silence: Condition[] = stopsOnSilence === true ? [['1 つでも途切れたら', '止める']] : [];
      return [
        ['停止距離', `${threshold} cm`],
        ['有効時間', `${timeout} 秒`],
        ...silence,
      ];
    } catch {
      return none;
    }
  };
  const limit = async (): Promise<Condition> => {
    const value = await number(deviceNode('diff_drive', base), 'max_acceleration');
    return ['加速の限界', value > 0 ? `${value} m/s²` : 'なし'];
  };
  const sensor = async (kind: 'ultrasonic' | 'lidar', name: string): Promise<{ condition: Condition; silence: number } | null> => {
    const node = deviceNode(kind, name);
    if ((await client.getParameter(node, 'mount')) !== base) return null;
    const [delay, noise, dropout, duration, reading] = await Promise.all([
      number(node, 'delay'),
      number(node, 'noise'),
      number(node, 'dropout'),
      number(node, 'dropout_duration'),
      client.getParameter(node, 'dropout_reading'),
    ]);
    const noiseCm = Math.round(noise * 1000) / 10;
    const traits = [delay > 0 ? `遅れ ${delay} 秒` : '遅れなし', noise > 0 ? `ノイズ ${noiseCm} cm` : 'ノイズなし'];
    const isSilent = reading !== 'clear';
    if (dropout > 0) {
      const gap = duration > 0 ? `${duration} 秒ずつ` : '1 回分ずつ';
      traits.push(`欠測 ${Math.round(dropout * 100)}%（${gap}、${isSilent ? '届かない' : '何もないと読む'}）`);
    }
    return { condition: [name, traits.join('・')], silence: dropout > 0 && isSilent ? duration : 0 };
  };
  const pillars = async (): Promise<Condition> => {
    const value = await client.getParameter(WORLD_NODE, 'pillars');
    return ['柱', Array.isArray(value) && value.length > 0 ? value.map((text) => `(${text})`).join(' ') : 'なし'];
  };

  const [control, acceleration, posts, ...found] = await Promise.all([
    controller(),
    limit(),
    pillars(),
    ...ultrasonics.map((name) => sensor('ultrasonic', name).catch(() => null)),
    ...lidars.map((name) => sensor('lidar', name).catch(() => null)),
  ]);
  const sensors = found.filter((one) => one !== null);
  return {
    conditions: [...control, acceleration, ...sensors.map(({ condition }) => condition), posts],
    silence: Math.max(0, ...sensors.map(({ silence }) => silence)),
  };
}
