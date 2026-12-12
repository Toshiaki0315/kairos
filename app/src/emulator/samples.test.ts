import { describe, expect, it } from 'vitest';
import { nodeOfDevice } from '../ros/devices';
import { SAMPLES } from './samples';
import { parseSetup, serializeSetup } from './setupFile';

describe('SAMPLES', () => {
  it('offers the robots, then the driving tests, in this order', () => {
    expect(SAMPLES.map(({ id, title }) => [id, title])).toEqual([
      ['arm', 'アームロボット'],
      ['car', '自動運転車'],
      ['biped', '二足歩行ロボット'],
      ['amr', '搬送ロボット'],
      ['drone', 'ドローン'],
      ['drive', '走行テスト'],
      ['own-control', '自分の制御を試す'],
    ]);
  });

  it('has the driving test once more, with nothing that drives it', () => {
    const devices = (id: string) => SAMPLES.find((sample) => sample.id === id)!.setup.devices;

    expect(devices('own-control')).toEqual(devices('drive').filter(({ kind }) => kind !== 'controller'));
  });

  describe.each(SAMPLES.map((sample) => [sample.title, sample] as const))('%s', (_title, sample) => {
    it('is a setup file the app can load', () => {
      expect(parseSetup(serializeSetup(sample.setup))).toEqual({ ok: true, setup: sample.setup });
    });

    it('says what it is and what to try', () => {
      expect(sample.description.length).toBeGreaterThan(20);
    });

    it('stays within 8 devices of a kind, as the device manager allows', () => {
      const counts = new Map<string, number>();
      for (const { kind } of sample.setup.devices) counts.set(kind, (counts.get(kind) ?? 0) + 1);
      for (const count of counts.values()) expect(count).toBeLessThanOrEqual(8);
    });

    it('puts its sensors only on bases it has', () => {
      const bases = sample.setup.devices.filter(({ kind }) => kind === 'diff_drive').map(({ name }) => name);
      for (const { parameters } of sample.setup.devices) {
        if (parameters.mount !== undefined) expect(bases).toContain(parameters.mount);
      }
    });

    it('wires its devices only to topics of its own devices or to /emergency_stop', () => {
      const nodes = sample.setup.devices
        .filter(({ kind }) => kind !== 'controller')
        .map(({ kind, name }) => nodeOfDevice(kind, name));
      for (const device of sample.setup.devices) {
        for (const [parameter, value] of Object.entries(device.parameters)) {
          if (!/topics?$/.test(parameter)) continue;
          for (const topic of [value].flat()) {
            if (typeof topic !== 'string' || !topic.startsWith('/')) continue;
            const known = topic === '/emergency_stop' || nodes.some((node) => topic.startsWith(`${node}/`));
            expect(known, `${device.kind} ${device.name}: ${parameter} = ${topic}`).toBe(true);
          }
        }
      }
    });
  });
});
