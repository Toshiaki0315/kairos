import {
  addDevice,
  DEVICE_NAME_KEYS,
  nodeOfDevice,
  removeDevice,
  SAFETY_CONTROLLER_DEVICE,
  WORLD_DEVICE,
  type DeviceKind,
  type DeviceNames,
  type HardwareKind,
} from '../ros/devices';
import { listParameters, ParameterType } from '../ros/parameters';
import { ServiceConnectionLostError, type ParameterValue, type RosClient } from '../ros/types';
import { errorMessage } from './errors';

/** What the first fields of a setup file say, so another JSON file is not mistaken for one. */
export const SETUP_FORMAT = 'kairos-setup';
export const SETUP_VERSION = 1;

/** A device as the setup file names it: its kind and name, as /device_manager adds it. */
export interface DeviceRef {
  kind: DeviceKind;
  name: string;
}

export interface SetupDevice extends DeviceRef {
  /** The node's parameters: these include its wiring (topic and the like) as well as its settings. */
  parameters: Record<string, ParameterValue>;
}

/** The devices running at one time and their parameters: what a setup file holds. */
export interface Setup {
  format: typeof SETUP_FORMAT;
  version: typeof SETUP_VERSION;
  devices: SetupDevice[];
}

export type ParsedSetup = { ok: true; setup: Setup } | { ok: false; error: string };

export interface ApplyOptions {
  /** How many times to try setting a parameter: a node just added may not answer yet. */
  retries?: number;
  wait?: (ms: number) => Promise<void>;
}

const KINDS = new Set<string>([...Object.keys(DEVICE_NAME_KEYS), 'controller', 'world']);
/** The kinds there is one of at most, and the only name it can have. */
const ONLY_NAMES: Partial<Record<string, string>> = { controller: SAFETY_CONTROLLER_DEVICE, world: WORLD_DEVICE };
// The same rule as kairos_nodes/devices.py.
const NAME = /^[a-z][a-z0-9_]{0,15}$/;
/** Parameters every ROS node has, which say nothing about the device. */
const COMMON_PARAMETERS = new Set(['use_sim_time', 'start_type_description_service']);
const SAVED_TYPES = new Set<number>([ParameterType.BOOL, ParameterType.DOUBLE, ParameterType.STRING, ParameterType.STRING_ARRAY]);
const RETRY_MS = 300;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const nodeOf = ({ kind, name }: DeviceRef) => nodeOfDevice(kind, name);

function label({ kind, name }: DeviceRef): string {
  return `${kind} ${name}`;
}

/** The devices in the graph, kind by kind, then the driving world and the safety controller if they run. */
export function devicesInSetup(devices: DeviceNames, controllerRunning: boolean, worldRunning = false): DeviceRef[] {
  const found: DeviceRef[] = [];
  for (const [kind, key] of Object.entries(DEVICE_NAME_KEYS) as [HardwareKind, keyof DeviceNames][]) {
    for (const name of devices[key]) found.push({ kind, name });
  }
  if (worldRunning) found.push({ kind: 'world', name: WORLD_DEVICE });
  if (controllerRunning) found.push({ kind: 'controller', name: SAFETY_CONTROLLER_DEVICE });
  return found;
}

const sameDevice = (a: DeviceRef) => (b: DeviceRef) => a.kind === b.kind && a.name === b.name;

/** The devices of `before` that `setup` does not have: those loading it removes. */
export function devicesRemovedBy(before: DeviceRef[], setup: Setup): DeviceRef[] {
  return before.filter((device) => !setup.devices.some(sameDevice(device)));
}

/** `devices` without the hardware devices of `gone`. */
export function withoutDevices(devices: DeviceNames, gone: DeviceRef[]): DeviceNames {
  const kept = { ...devices };
  for (const { kind, name } of gone) {
    if (kind === 'controller' || kind === 'world') continue;
    const key = DEVICE_NAME_KEYS[kind];
    kept[key] = kept[key].filter((n) => n !== name);
  }
  return kept;
}

/** Whether any device of `refs` is still in `found`. */
export function anyListed(found: DeviceRef[], refs: DeviceRef[]): boolean {
  return refs.some((ref) => found.some(sameDevice(ref)));
}

/** Reads every parameter of each device into a setup. */
export async function captureSetup(client: RosClient, devices: DeviceRef[]): Promise<Setup> {
  const captured = await Promise.all(
    devices.map(async (device): Promise<SetupDevice> => {
      const parameters: Record<string, ParameterValue> = {};
      for (const parameter of await listParameters(client, nodeOf(device))) {
        if (COMMON_PARAMETERS.has(parameter.name) || parameter.name.startsWith('qos_overrides.')) continue;
        if (!SAVED_TYPES.has(parameter.type) || parameter.value === undefined) continue;
        parameters[parameter.name] = parameter.value as ParameterValue;
      }
      return { kind: device.kind, name: device.name, parameters };
    }),
  );
  return { format: SETUP_FORMAT, version: SETUP_VERSION, devices: captured };
}

export function serializeSetup(setup: Setup): string {
  return `${JSON.stringify(setup, null, 2)}\n`;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function isParameterValue(value: unknown): value is ParameterValue {
  if (typeof value === 'boolean' || typeof value === 'string') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

/** Reads a setup file, or says in Japanese why it cannot be used. */
export function parseSetup(text: string): ParsedSetup {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, error: 'JSON として読めません' };
  }
  if (!isRecord(data) || data.format !== SETUP_FORMAT) {
    return { ok: false, error: 'KaiRos の組み合わせのファイルではありません' };
  }
  if (data.version !== SETUP_VERSION) return { ok: false, error: `このアプリでは読めない版です（${String(data.version)}）` };
  if (!Array.isArray(data.devices)) return { ok: false, error: 'devices がありません' };

  const devices: SetupDevice[] = [];
  const seen = new Set<string>();
  for (const [i, entry] of data.devices.entries()) {
    const where = `${i + 1} 番目のデバイス`;
    if (!isRecord(entry)) return { ok: false, error: `${where}: 形が違います` };
    const { kind, name, parameters = {} } = entry;
    if (typeof kind !== 'string' || !KINDS.has(kind)) return { ok: false, error: `${where}: 種類 ${String(kind)} は使えません` };
    const onlyName = ONLY_NAMES[kind];
    if (typeof name !== 'string' || (onlyName === undefined ? !NAME.test(name) : name !== onlyName)) return { ok: false, error: `${where}: 名前 ${String(name)} は使えません` };
    const key = `${kind}/${name}`;
    if (seen.has(key)) return { ok: false, error: `${where}: ${kind} ${name} が 2 回あります` };
    seen.add(key);
    if (!isRecord(parameters)) return { ok: false, error: `${where}: parameters の形が違います` };
    for (const [parameter, value] of Object.entries(parameters)) {
      if (!isParameterValue(value)) return { ok: false, error: `${where}: パラメータ ${parameter} の値は使えません` };
    }
    devices.push({ kind: kind as DeviceKind, name, parameters: parameters as Record<string, ParameterValue> });
  }
  return { ok: true, setup: { format: SETUP_FORMAT, version: SETUP_VERSION, devices } };
}

const INTERRUPTED = '接続が切れたため、読み込みを途中でやめました。つながったら、もう一度読み込んでください';

async function setWithRetries(
  client: RosClient,
  node: string,
  name: string,
  value: ParameterValue,
  retries: number,
  wait: (ms: number) => Promise<void>,
) {
  for (let attempt = 1; ; attempt++) {
    try {
      await client.setParameter(node, name, value);
      return;
    } catch (e) {
      if (attempt >= retries || e instanceof ServiceConnectionLostError) throw e;
      await wait(RETRY_MS);
    }
  }
}

/** How a setup was put in place: what could not be done, and what was. */
export interface Applied {
  /** What could not be done, each in a sentence. */
  problems: string[];
  /** The devices that were running and are removed now. */
  removed: DeviceRef[];
  /** The devices of the setup that are running now. */
  added: DeviceRef[];
}

/**
 * Removes the devices running now, adds those of the setup and sets their parameters. Says what
 * could not be done; the rest goes ahead, unless the connection ended: what answers next may be
 * another container, which is not to get half a setup. The safety controller drives whatever it
 * finds, so it comes last, when the others are as the setup says.
 */
export async function applySetup(
  client: RosClient,
  current: DeviceRef[],
  setup: Setup,
  { retries = 10, wait = sleep }: ApplyOptions = {},
): Promise<Applied> {
  const problems: string[] = [];
  const removed: DeviceRef[] = [];
  const running: DeviceRef[] = [];
  const note = (what: string, e: unknown) => {
    if (e instanceof ServiceConnectionLostError) throw new Error(INTERRUPTED);
    problems.push(`${what}: ${errorMessage(e)}`);
  };
  for (const device of current) {
    try {
      await removeDevice(client, device.kind, device.name);
      removed.push(device);
    } catch (e) {
      note(`${label(device)} を削除できません`, e);
    }
  }
  const start = async (devices: SetupDevice[]) => {
    const added: SetupDevice[] = [];
    for (const device of devices) {
      try {
        await addDevice(client, device.kind, device.name);
        added.push(device);
      } catch (e) {
        note(`${label(device)} を追加できません`, e);
      }
    }
    running.push(...added.map(({ kind, name }) => ({ kind, name })));
    for (const device of added) {
      for (const [name, value] of Object.entries(device.parameters)) {
        try {
          await setWithRetries(client, nodeOf(device), name, value, retries, wait);
        } catch (e) {
          note(`${label(device)} のパラメータ ${name}`, e);
        }
      }
    }
  };
  await start(setup.devices.filter(({ kind }) => kind !== 'controller'));
  await start(setup.devices.filter(({ kind }) => kind === 'controller'));
  return { problems, removed, added: running };
}
