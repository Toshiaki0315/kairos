import type { RosClient } from './types';

/** Virtual devices that /device_manager can start and stop at runtime. */
export type DeviceKind = 'sensor' | 'motor';

export interface DeviceNames {
  sensors: string[];
  motors: string[];
}

interface DeviceResponse {
  success: boolean;
  message: string;
}

const NAMESPACES: Record<DeviceKind, string> = { sensor: '/sensors', motor: '/motors' };

export function deviceNode(kind: DeviceKind, name: string): string {
  return `${NAMESPACES[kind]}/${name}`;
}

export function sensorTopic(name: string): string {
  return `/sensors/${name}/distance`;
}

export function motorTopic(name: string): string {
  return `/motors/${name}/cmd_vel`;
}

/** Picks /sensors/<name> and /motors/<name> out of the node names in the ROS graph. */
export function devicesFromGraph(nodeNames: string[]): DeviceNames {
  const pick = (prefix: string) =>
    nodeNames
      .map((node) => new RegExp(`^${prefix}/([^/]+)$`).exec(node)?.[1])
      .filter((name): name is string => name !== undefined)
      .sort();
  return { sensors: pick('/sensors'), motors: pick('/motors') };
}

async function callDeviceManager(client: RosClient, service: string, type: string, kind: DeviceKind, name: string) {
  const response = await client.callService<DeviceResponse>(`/device_manager/${service}`, type, { kind, name });
  if (!response.success) throw new Error(response.message);
}

export function addDevice(client: RosClient, kind: DeviceKind, name: string): Promise<void> {
  return callDeviceManager(client, 'add_device', 'kairos_interfaces/srv/AddDevice', kind, name);
}

export function removeDevice(client: RosClient, kind: DeviceKind, name: string): Promise<void> {
  return callDeviceManager(client, 'remove_device', 'kairos_interfaces/srv/RemoveDevice', kind, name);
}
