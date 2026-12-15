import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEVICE_NAME_KEYS } from '../src/ros/devices';

// The window and the ROS 2 nodes are written in two languages, so what both must agree on is
// written twice. Nothing else compares the two copies: these tests read both sources and do.

const root = new URL('../../', import.meta.url);
const read = (file: string) => readFileSync(new URL(file, root), 'utf8');
const NODES = 'ros2_ws/src/kairos_nodes/kairos_nodes';

/** The number a Python module gives a constant. */
function python(module: string, name: string): number {
  const found = new RegExp(`^${name} = (-?[0-9.]+)\\s*(?:#.*)?$`, 'm').exec(read(`${NODES}/${module}.py`));
  if (!found) throw new Error(`${module}.py has no number named ${name}`);
  return Number(found[1]);
}

/** The number a TypeScript file gives a constant (`const NAME = 1;`) or a field (`name: 1,`). */
function typescript(file: string, name: string): number {
  const found = new RegExp(`^(?:export )?const ${name} = (-?[0-9.]+);$|^\\s+${name}: (-?[0-9.]+),$`, 'm').exec(
    read(`app/src/${file}`),
  );
  if (!found) throw new Error(`${file} has no number named ${name}`);
  return Number(found[1] ?? found[2]);
}

/** [TypeScript file, its name, Python module, its name, how many of the window's units make one of the node's]. */
const SHARED: [string, string, string, string, number?][] = [
  ['emulator/SafetyControllerCard.tsx', 'DEFAULT_THRESHOLD', 'safety_logic', 'DEFAULT_THRESHOLD'],
  ['emulator/SafetyControllerCard.tsx', 'DEFAULT_SENSOR_TIMEOUT', 'safety_logic', 'DEFAULT_SENSOR_TIMEOUT'],
  ['missions/missions.ts', 'STOP_DISTANCE', 'safety_logic', 'DEFAULT_THRESHOLD'],
  ['missions/missions.ts', 'SENSOR_TIMEOUT', 'safety_logic', 'DEFAULT_SENSOR_TIMEOUT'],
  ['missions/missions.ts', 'CMD_TIMEOUT', 'virtual_motor', 'DEFAULT_CMD_TIMEOUT'],
  ['emulator/MotorCard.tsx', 'DEFAULT_CMD_TIMEOUT', 'virtual_motor', 'DEFAULT_CMD_TIMEOUT'],
  ['emulator/ConverterCard.tsx', 'DEFAULT_THRESHOLD', 'converter', 'DEFAULT_THRESHOLD'],
  ['emulator/BldcMotorCard.tsx', 'MAX_VELOCITY', 'bldc_motor', 'MAX_VELOCITY'],
  ['emulator/DiffDriveCard.tsx', 'MAX_LINEAR', 'diff_drive', 'MAX_LINEAR'],
  ['emulator/DiffDriveCard.tsx', 'MAX_ANGULAR', 'diff_drive', 'MAX_ANGULAR'],
  ['emulator/LinearActuatorCard.tsx', 'STROKE_MM', 'linear_actuator', 'STROKE_M', 1000],
  ['emulator/ServoCard.tsx', 'MIN_ANGLE', 'servo', 'MIN_ANGLE'],
  ['emulator/ServoCard.tsx', 'MAX_ANGLE', 'servo', 'MAX_ANGLE'],
  ['emulator/ServoCard.tsx', 'START_ANGLE', 'servo', 'START_ANGLE'],
  ['emulator/StepperCard.tsx', 'STEPS_PER_REVOLUTION', 'stepper', 'STEPS_PER_REVOLUTION'],
  ['emulator/UltrasonicCard.tsx', 'DEFAULT_DISTANCE_CM', 'ultrasonic', 'DEFAULT_DISTANCE_M', 100],
  ['emulator/UltrasonicCard.tsx', 'MAX_DISTANCE_CM', 'ultrasonic', 'MAX_DISTANCE_M', 100],
  ['emulator/SensorCard.tsx', 'min', 'distance_sensor', 'MIN_DISTANCE_CM'],
  ['emulator/SensorCard.tsx', 'max', 'distance_sensor', 'MAX_DISTANCE_CM'],
  ['emulator/SensorCard.tsx', 'initial', 'distance_sensor', 'DEFAULT_DISTANCE_CM'],
  ['emulator/ThermometerCard.tsx', 'min', 'thermometer', 'MIN_TEMPERATURE_C'],
  ['emulator/ThermometerCard.tsx', 'max', 'thermometer', 'MAX_TEMPERATURE_C'],
  ['emulator/ThermometerCard.tsx', 'initial', 'thermometer', 'DEFAULT_TEMPERATURE_C'],
  ['emulator/LightSensorCard.tsx', 'min', 'light_sensor', 'MIN_ILLUMINANCE_LX'],
  ['emulator/LightSensorCard.tsx', 'max', 'light_sensor', 'MAX_ILLUMINANCE_LX'],
  ['emulator/LightSensorCard.tsx', 'initial', 'light_sensor', 'DEFAULT_ILLUMINANCE_LX'],
  ['workbench/drivingWorld.ts', 'ROOM_HALF_X', 'world', 'ROOM_HALF_X'],
  ['workbench/drivingWorld.ts', 'ROOM_HALF_Y', 'world', 'ROOM_HALF_Y'],
  ['workbench/drivingWorld.ts', 'BODY_RADIUS', 'world', 'BODY_RADIUS'],
  ['workbench/drivingWorld.ts', 'MAX_PILLARS', 'world', 'MAX_PILLARS'],
];

describe('what the window and the ROS 2 nodes both write down', () => {
  it.each(SHARED)('%s %s is %s.py %s', (file, name, module, constant, perUnit = 1) => {
    expect(typescript(file, name)).toBeCloseTo(python(module, constant) * perUnit, 9);
  });

  const pythonKinds = () => {
    const tuple = /^KINDS = \(([^)]*)\)/m.exec(read(`${NODES}/devices.py`));
    return [...(tuple?.[1] ?? '').matchAll(/'([a-z_]+)'/g)].map((m) => m[1]).sort();
  };

  it('names the same kinds of device', () => {
    const union = /export type DeviceKind =([^;]*);/.exec(read('app/src/ros/devices.ts'));
    const kinds = [...(union?.[1] ?? '').matchAll(/'([a-z_]+)'/g)].map((m) => m[1]).sort();

    expect(kinds.length).toBeGreaterThan(0);
    expect(kinds).toEqual(pythonKinds());
  });

  it('can start every kind the manager checks, and lists each of them', () => {
    const manager = read(`${NODES}/device_manager.py`);
    const factories = /^DEVICE_FACTORIES = \{([\s\S]*?)^\}/m.exec(manager);
    const started = [...(factories?.[1] ?? '').matchAll(/^ {4}'([a-z_]+)':/gm)].map((m) => m[1]).sort();
    const listed = [...manager.matchAll(/^ {4}'([a-z_]+)': '[a-z_]+',$/gm)].map((m) => m[1]).sort();

    expect(started).toEqual(pythonKinds());
    expect(listed).toEqual(pythonKinds());
  });

  it('offers every kind of hardware once in the form that adds a device', () => {
    const form = read('app/src/emulator/AddDeviceForm.tsx');
    const offered = [...form.matchAll(/^ {6}\['([a-z_]+)', '/gm)].map((m) => m[1]).sort();

    expect(offered).toEqual(Object.keys(DEVICE_NAME_KEYS).sort());
  });

  it('reads the list of devices under the names the service sends', () => {
    const fields = [...read('ros2_ws/src/kairos_interfaces/srv/ListDevices.srv').matchAll(/^string\[\] (\w+)$/gm)].map(
      (m) => m[1],
    );
    const snake = (key: string) => key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);

    expect(fields).toEqual(expect.arrayContaining(Object.values(DEVICE_NAME_KEYS).map(snake)));
  });

  it('accepts the same names for a device', () => {
    const inPython = /^_NAME = re\.compile\(r'([^']+)'\)$/m.exec(read(`${NODES}/devices.py`));
    const inTypescript = /^const NAME = \/(.+)\/;$/m.exec(read('app/src/emulator/setupFile.ts'));

    expect(inPython?.[1]).toBeTruthy();
    expect(inTypescript?.[1]).toBe(inPython?.[1]);
  });
});
