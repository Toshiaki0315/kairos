import { deviceNode, devicesFromGraph, diffDriveTopic, resolveTopic, SAFETY_CONTROLLER_DEVICE, WORLD_NODE } from '../ros/devices';
import { driverName } from '../ros/drivers';
import { fetchRosGraph } from '../ros/rosGraph';
import type { RosClient } from '../ros/types';
import { CONDITION_NAMES, type Condition, type SensorFacts, type TrialFacts } from './trial';

/** An ultrasonic and a LiDAR can have the same name, and conditions are told apart by theirs. */
const SENSOR_KINDS: Record<SensorFacts['kind'], string> = { ultrasonic: '超音波', lidar: 'LiDAR' };

export interface TrialConditions {
  /** To go with the results, and to notice when something is set differently. */
  conditions: Condition[];
  facts: TrialFacts;
  /** How long (s) the sensors on the base can be silent at a time; a base that waits has not stopped. */
  silence: number;
  /** The topic the base takes its commands from. */
  input: string;
  /** The nodes that send on it. Only runs with a single one say something about it. */
  drivers: readonly string[];
}

/**
 * Reads from the nodes what decides where `base` stops, so that trials can be told apart later.
 * The graph has a controller or sensor that was just stopped for a moment more; one that does
 * not answer is taken for gone.
 */
export async function readConditions(client: RosClient, base: string): Promise<TrialConditions> {
  const baseNode = deviceNode('diff_drive', base);
  const [graph, topic] = await Promise.all([fetchRosGraph(client), client.getParameter(baseNode, 'topic')]);
  const input = typeof topic === 'string' && topic !== '' ? resolveTopic(baseNode, topic) : diffDriveTopic(base, 'cmd_vel');
  const drivers = graph.senders[input] ?? [];
  const { ultrasonics, lidars } = devicesFromGraph(graph.allNodes);
  const number = async (node: string, name: string) => {
    const value = await client.getParameter(node, name);
    return typeof value === 'number' ? value : 0;
  };

  const controller = async (): Promise<{ conditions: Condition[]; threshold: number | null }> => {
    const node = `/${SAFETY_CONTROLLER_DEVICE}`;
    const driver = drivers.length === 0 ? 'なし' : drivers.map(driverName).join('・');
    const other = { conditions: [[CONDITION_NAMES.driver, driver]] satisfies Condition[], threshold: null };
    if (!drivers.includes(node)) return other;
    try {
      const [enabled, threshold, timeout, stopsOnSilence] = await Promise.all([
        client.getParameter(node, 'enabled'),
        number(node, 'threshold'),
        number(node, 'sensor_timeout'),
        client.getParameter(node, 'stop_on_silence'),
      ]);
      // Switched off, it goes on sending its speed, whatever the sensors say.
      if (enabled === false) return { conditions: [[CONDITION_NAMES.driver, `${driver}（無効）`]], threshold: null };
      const silence: Condition[] = stopsOnSilence === true ? [[CONDITION_NAMES.stopOnSilence, '止める']] : [];
      return {
        conditions: [
          [CONDITION_NAMES.driver, driver],
          [CONDITION_NAMES.threshold, `${threshold} cm`],
          [CONDITION_NAMES.sensorTimeout, `${timeout} 秒`],
          ...silence,
        ],
        threshold,
      };
    } catch {
      return other;
    }
  };
  const sensor = async (kind: SensorFacts['kind'], name: string): Promise<{ condition: Condition; facts: SensorFacts } | null> => {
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
    return { condition: [`${SENSOR_KINDS[kind]} ${name}`, traits.join('・')], facts: { kind, name, delay, dropout, dropoutDuration: duration, isSilent } };
  };
  const pillars = async (): Promise<Condition> => {
    const value = await client.getParameter(WORLD_NODE, 'pillars');
    return [CONDITION_NAMES.pillars, Array.isArray(value) && value.length > 0 ? value.map((text) => `(${text})`).join(' ') : 'なし'];
  };

  const [control, maxAcceleration, posts, ...found] = await Promise.all([
    controller(),
    number(baseNode, 'max_acceleration'),
    pillars(),
    ...ultrasonics.map((name) => sensor('ultrasonic', name).catch(() => null)),
    ...lidars.map((name) => sensor('lidar', name).catch(() => null)),
  ]);
  const sensors = found.filter((one) => one !== null);
  const limit: Condition = [CONDITION_NAMES.maxAcceleration, maxAcceleration > 0 ? `${maxAcceleration} m/s²` : 'なし'];
  return {
    conditions: [...control.conditions, limit, ...sensors.map(({ condition }) => condition), posts],
    facts: { threshold: control.threshold, maxAcceleration, sensors: sensors.map(({ facts }) => facts) },
    silence: Math.max(0, ...sensors.map(({ facts }) => (facts.dropout > 0 && facts.isSilent ? facts.dropoutDuration : 0))),
    input,
    drivers,
  };
}
