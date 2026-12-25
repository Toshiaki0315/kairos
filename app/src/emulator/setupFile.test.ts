import { describe, expect, it, vi } from 'vitest';
import type { DeviceNames } from '../ros/devices';
import { ParameterType, type RosParameterValue } from '../ros/parameters';
import { FakeRosClient } from '../ros/testing/FakeRosClient';
import { ServiceConnectionLostError } from '../ros/types';
import {
  applySetup,
  captureSetup,
  devicesInSetup,
  parseSetup,
  serializeSetup,
  SETUP_FORMAT,
  type Setup,
} from './setupFile';

const none: DeviceNames = {
  sensors: [],
  motors: [],
  switches: [],
  leds: [],
  thermometers: [],
  lightSensors: [],
  ultrasonics: [],
  imus: [],
  lidars: [],
  gps: [],
  steppers: [],
  bldcMotors: [],
  linearActuators: [],
  diffDrives: [],
  colorSensors: [],
  converters: [],
  servos: [],
  buzzers: [],
};

const value = (v: unknown): RosParameterValue => {
  if (typeof v === 'boolean') return { type: ParameterType.BOOL, bool_value: v };
  if (typeof v === 'number') return { type: ParameterType.DOUBLE, double_value: v };
  if (typeof v === 'string') return { type: ParameterType.STRING, string_value: v };
  if (Array.isArray(v)) return { type: ParameterType.STRING_ARRAY, string_array_value: v };
  return { type: ParameterType.NOT_SET };
};

/** Plays a node's list_parameters and get_parameters services with these parameters. */
function serveParameters(client: FakeRosClient, node: string, parameters: Record<string, unknown>) {
  client.services.set(`${node}/list_parameters`, () => ({ result: { names: Object.keys(parameters) } }));
  client.services.set(`${node}/get_parameters`, (request) => ({
    values: (request.names as string[]).map((name) => value(parameters[name])),
  }));
  client.services.set(`${node}/describe_parameters`, (request) => ({
    descriptors: (request.names as string[]).map(() => ({ type: ParameterType.STRING_ARRAY })),
  }));
}

/** Plays /device_manager, keeping the devices it hosts. */
function serveDeviceManager(client: FakeRosClient, refuse: string[] = []) {
  const hosted = new Set<string>();
  client.services.set('/device_manager/add_device', ({ kind, name }) => {
    if (refuse.includes(`${kind}/${name}`)) return { success: false, message: `no room for ${name}` };
    hosted.add(`${kind}/${name}`);
    return { success: true, message: '' };
  });
  client.services.set('/device_manager/remove_device', ({ kind, name }) => {
    hosted.delete(`${kind}/${name}`);
    return { success: true, message: '' };
  });
  return hosted;
}

describe('devicesInSetup', () => {
  it('lists the devices of the graph by kind and name, the safety controller too', () => {
    expect(devicesInSetup({ ...none, sensors: ['front'], leds: ['desk'], diffDrives: ['rover'] }, true)).toEqual([
      { kind: 'sensor', name: 'front' },
      { kind: 'led', name: 'desk' },
      { kind: 'diff_drive', name: 'rover' },
      { kind: 'controller', name: 'safety_controller' },
    ]);
    expect(devicesInSetup({ ...none, motors: ['main'] }, false)).toEqual([{ kind: 'motor', name: 'main' }]);
  });

  it('lists the driving world too while it runs', () => {
    expect(devicesInSetup({ ...none, diffDrives: ['rover'] }, true, true)).toEqual([
      { kind: 'diff_drive', name: 'rover' },
      { kind: 'world', name: 'world' },
      { kind: 'controller', name: 'safety_controller' },
    ]);
  });
});

describe('captureSetup', () => {
  it("reads each device's parameters, leaving out the ones every ROS node has", async () => {
    const client = new FakeRosClient();
    serveParameters(client, '/sensors/front', {
      distance: 35,
      topic: '~/distance',
      use_sim_time: false,
      start_type_description_service: true,
    });
    serveParameters(client, '/leds/desk', { color: 'blue', topic: '/switches/door/state' });
    serveParameters(client, '/safety_controller', {
      enabled: true,
      threshold: 20,
      extra_sensors: undefined,
      'qos_overrides./parameter_events.publisher.depth': 1000,
    });

    const setup = await captureSetup(client, [
      { kind: 'sensor', name: 'front' },
      { kind: 'led', name: 'desk' },
      { kind: 'controller', name: 'safety_controller' },
    ]);

    expect(setup).toEqual({
      format: SETUP_FORMAT,
      version: 1,
      devices: [
        { kind: 'sensor', name: 'front', parameters: { distance: 35, topic: '~/distance' } },
        { kind: 'led', name: 'desk', parameters: { color: 'blue', topic: '/switches/door/state' } },
        { kind: 'controller', name: 'safety_controller', parameters: { enabled: true, threshold: 20 } },
      ],
    });
  });
});

describe('a setup with the driving world', () => {
  const setup: Setup = {
    format: SETUP_FORMAT,
    version: 1,
    devices: [
      { kind: 'diff_drive', name: 'rover', parameters: { max_acceleration: 0.5 } },
      { kind: 'controller', name: 'safety_controller', parameters: { threshold: 45 } },
      { kind: 'world', name: 'world', parameters: { pillars: ['1.0, 0.5, 0.2'] } },
    ],
  };

  it('is read from /world, and reads back the same', async () => {
    const client = new FakeRosClient();
    serveParameters(client, '/world', { pillars: ['1.0, 0.5, 0.2'] });

    const captured = await captureSetup(client, [{ kind: 'world', name: 'world' }]);

    expect(captured.devices).toEqual([setup.devices[2]]);
    expect(parseSetup(serializeSetup(setup))).toEqual({ ok: true, setup });
  });

  it('has only the one world, named world', () => {
    const text = JSON.stringify({ format: SETUP_FORMAT, version: 1, devices: [{ kind: 'world', name: 'moon', parameters: {} }] });

    expect(parseSetup(text)).toEqual({ ok: false, error: '1 番目のデバイス: 名前 moon は使えません' });
  });

  it('starts the safety controller last, so that nothing drives before everything is as it was saved', async () => {
    const client = new FakeRosClient();
    const steps: string[] = [];
    client.services.set('/device_manager/add_device', ({ kind }) => {
      steps.push(`add ${String(kind)}`);
      return { success: true, message: '' };
    });
    client.setParameter.mockImplementation(async (node, name) => void steps.push(`${node} ${name}`));

    expect((await applySetup(client, [], setup)).problems).toEqual([]);

    expect(steps).toEqual([
      'add diff_drive',
      'add world',
      '/diff_drives/rover max_acceleration',
      '/world pillars',
      'add controller',
      '/safety_controller threshold',
    ]);
  });
});

describe('serializeSetup and parseSetup', () => {
  const setup: Setup = {
    format: SETUP_FORMAT,
    version: 1,
    devices: [
      { kind: 'sensor', name: 'front', parameters: { distance: 35, topic: '~/distance' } },
      { kind: 'controller', name: 'safety_controller', parameters: { enabled: false, extra_sensors: ['/my_range'] } },
    ],
  };

  it('writes readable JSON that reads back the same', () => {
    const text = serializeSetup(setup);
    expect(text).toContain('\n  "format": "kairos-setup",\n');
    expect(text.endsWith('}\n')).toBe(true);
    expect(parseSetup(text)).toEqual({ ok: true, setup });
  });

  it.each([
    ['not JSON', '{', 'JSON として読めません'],
    ['another kind of file', JSON.stringify({ format: 'other', version: 1, devices: [] }), 'KaiRos の組み合わせのファイルではありません'],
    ['a newer version', JSON.stringify({ format: SETUP_FORMAT, version: 2, devices: [] }), 'このアプリでは読めない版です（2）'],
    ['no device list', JSON.stringify({ format: SETUP_FORMAT, version: 1 }), 'devices がありません'],
    [
      'an unknown kind',
      JSON.stringify({ format: SETUP_FORMAT, version: 1, devices: [{ kind: 'robot_arm', name: 'a', parameters: {} }] }),
      '1 番目のデバイス: 種類 robot_arm は使えません',
    ],
    [
      'a bad name',
      JSON.stringify({ format: SETUP_FORMAT, version: 1, devices: [{ kind: 'led', name: 'Desk Lamp', parameters: {} }] }),
      '1 番目のデバイス: 名前 Desk Lamp は使えません',
    ],
    [
      'a renamed safety controller',
      JSON.stringify({ format: SETUP_FORMAT, version: 1, devices: [{ kind: 'controller', name: 'guard', parameters: {} }] }),
      '1 番目のデバイス: 名前 guard は使えません',
    ],
    [
      'the same device twice',
      JSON.stringify({
        format: SETUP_FORMAT,
        version: 1,
        devices: [
          { kind: 'led', name: 'desk', parameters: {} },
          { kind: 'led', name: 'desk', parameters: {} },
        ],
      }),
      '2 番目のデバイス: led desk が 2 回あります',
    ],
    [
      'a parameter value of another type',
      JSON.stringify({ format: SETUP_FORMAT, version: 1, devices: [{ kind: 'led', name: 'desk', parameters: { color: { r: 1 } } }] }),
      '1 番目のデバイス: パラメータ color の値は使えません',
    ],
  ])('refuses %s, saying why', (_case, text, error) => {
    expect(parseSetup(text)).toEqual({ ok: false, error });
  });
});

describe('applySetup', () => {
  const setup: Setup = {
    format: SETUP_FORMAT,
    version: 1,
    devices: [
      { kind: 'sensor', name: 'rear', parameters: { distance: 80, topic: '~/distance' } },
      { kind: 'led', name: 'desk', parameters: { color: 'green' } },
    ],
  };

  it('replaces the devices running now with the ones of the file, and sets their parameters', async () => {
    const client = new FakeRosClient();
    const hosted = serveDeviceManager(client);
    hosted.add('sensor/front');
    hosted.add('controller/safety_controller');

    const { problems } = await applySetup(
      client,
      [
        { kind: 'sensor', name: 'front' },
        { kind: 'controller', name: 'safety_controller' },
      ],
      setup,
    );

    expect(problems).toEqual([]);
    expect([...hosted].sort()).toEqual(['led/desk', 'sensor/rear']);
    expect(client.params.get('/sensors/rear:distance')).toBe(80);
    expect(client.params.get('/sensors/rear:topic')).toBe('~/distance');
    expect(client.params.get('/leds/desk:color')).toBe('green');
    expect(client.params.get('/safety_controller:enabled')).toBeUndefined();
  });

  it('tries a parameter again while the new node is still starting, then gives up and says so', async () => {
    const client = new FakeRosClient();
    serveDeviceManager(client);
    let refusals = 2;
    const set = client.setParameter.getMockImplementation()!;
    client.setParameter.mockImplementation(async (node, name, v) => {
      if (name === 'distance' && refusals-- > 0) throw new Error('/sensors/rear/set_parameters failed: no service');
      if (name === 'color') throw new Error('unknown color "pink"');
      return set(node, name, v);
    });

    const { problems } = await applySetup(client, [], setup, { retries: 3, wait: async () => {} });

    expect(client.params.get('/sensors/rear:distance')).toBe(80);
    expect(problems).toEqual(['led desk のパラメータ color: unknown color "pink"']);
  });

  it.each(['remove', 'add', 'set'])('stops when the connection ends (%s): the rest is not for whatever answers next', async (step) => {
    const client = new FakeRosClient();
    const hosted = serveDeviceManager(client);
    hosted.add('sensor/front');
    const lose = (service: string) => {
      throw new ServiceConnectionLostError(service);
    };
    if (step === 'remove') client.services.set('/device_manager/remove_device', () => lose('/device_manager/remove_device'));
    if (step === 'add') client.services.set('/device_manager/add_device', () => lose('/device_manager/add_device'));
    if (step === 'set') client.setParameter.mockImplementation(async (node) => lose(`${node}/set_parameters`));
    const wait = vi.fn(async () => {});

    await expect(applySetup(client, [{ kind: 'sensor', name: 'front' }], setup, { wait })).rejects.toThrow(
      '接続が切れたため、読み込みを途中でやめました。つながったら、もう一度読み込んでください',
    );

    expect(wait).not.toHaveBeenCalled();
    expect(client.callService).toHaveBeenCalledTimes({ remove: 1, add: 2, set: 3 }[step]!);
    expect(client.setParameter).toHaveBeenCalledTimes(step === 'set' ? 1 : 0);
  });

  it('tells which devices it really removed and added, so the window can show what is there', async () => {
    const client = new FakeRosClient();
    serveDeviceManager(client, ['sensor/rear']);
    client.services.set('/device_manager/remove_device', ({ name }) =>
      name === 'main' ? { success: false, message: 'main is busy' } : { success: true, message: '' },
    );

    const result = await applySetup(
      client,
      [
        { kind: 'sensor', name: 'front' },
        { kind: 'motor', name: 'main' },
      ],
      setup,
      { retries: 1, wait: async () => {} },
    );

    expect(result.removed).toEqual([{ kind: 'sensor', name: 'front' }]);
    expect(result.added.map(({ kind, name }) => `${kind}/${name}`)).toEqual(['led/desk']);
    expect(result.problems).toEqual(['motor main を削除できません: main is busy', 'sensor rear を追加できません: no room for rear']);
  });

  it('goes on with the other devices when one cannot be added', async () => {
    const client = new FakeRosClient();
    const hosted = serveDeviceManager(client, ['sensor/rear']);

    const { problems } = await applySetup(client, [], setup, { retries: 1, wait: async () => {} });

    expect(problems).toEqual(['sensor rear を追加できません: no room for rear']);
    expect([...hosted]).toEqual(['led/desk']);
    expect(client.params.get('/leds/desk:color')).toBe('green');
  });
});
