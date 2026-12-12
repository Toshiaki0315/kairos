import { describe, expect, it } from 'vitest';
import type { RosGraph } from '../ros/rosGraph';
import { SAMPLES } from '../emulator/samples';
import { deviceGraph } from '../test/rosGraphFixtures';
import type { ParameterValue, ServiceCall } from '../ros/types';
import type { Sweep } from '../workbench/sweep';
import type { SensorFacts, Trial, TrialFacts, Verdict } from '../workbench/trial';
import {
  EMERGENCY_STOP_TOPIC,
  MISSION_GROUPS,
  MISSIONS,
  missionById,
  watchedParameters,
  watchedTopics,
  type MissionSnapshot,
  type Sample,
} from './missions';

const NOW = 100_000;
const fresh = (message: unknown): Sample => ({ message, receivedAt: NOW - 100 });
const stale = (message: unknown): Sample => ({ message, receivedAt: NOW - 5_000 });
const distance = (data: number) => ({ data });
const twist = (x: number) => ({ linear: { x, y: 0, z: 0 }, angular: { x: 0, y: 0, z: 0 } });

function snapshot(
  graph: RosGraph,
  latest: Record<string, Sample> = {},
  parameters: Record<string, ParameterValue> = {},
  first: Record<string, Sample> = {},
  serviceCalls: ServiceCall[] = [],
): MissionSnapshot {
  return {
    graph,
    latest: new Map(Object.entries(latest)),
    first: new Map(Object.entries(first)),
    staticFrames: new Map(),
    parameters: new Map(Object.entries(parameters)),
    serviceCalls,
    tests: [],
    now: NOW,
  };
}

function withoutController(graph: RosGraph): RosGraph {
  return { ...graph, nodes: graph.nodes.filter((n) => n.name !== '/safety_controller') };
}

/** Adds the GUI (rosbridge) publishing on a topic, as when the topic injector sends to it. */
function withGuiPublishing(graph: RosGraph, topic: string): RosGraph {
  return {
    ...graph,
    nodes: [...graph.nodes, { name: '/rosbridge_websocket', kind: 'gui', publishing: [topic], subscribing: [] }],
  };
}

/** Moves a sensor to another topic; the controller listens to it only when `controllerListens`. */
function rewired(graph: RosGraph, sensor: string, topic: string, controllerListens: boolean): RosGraph {
  return {
    ...graph,
    nodes: graph.nodes.map((n) => {
      if (n.name === `/sensors/${sensor}`) return { ...n, publishing: [topic] };
      if (n.name === '/safety_controller') {
        const others = n.subscribing.filter((t) => t !== `/sensors/${sensor}/distance`);
        return { ...n, subscribing: controllerListens ? [...others, topic] : others };
      }
      return n;
    }),
  };
}

const complete = (id: string, s: MissionSnapshot) => missionById(id).isComplete(s);

type Wiring = { name: string; publishing?: string[]; subscribing?: string[] };

/** Adds device nodes (switches, LEDs, thermometers, converters) wired as given. */
function withDevices(graph: RosGraph, ...wiring: Wiring[]): RosGraph {
  return {
    ...graph,
    nodes: [...graph.nodes, ...wiring.map((w) => ({ kind: 'device' as const, publishing: [], subscribing: [], ...w }))],
  };
}

const on = (data: boolean) => ({ data });

describe('missions', () => {
  it('are twenty-seven, each with a goal, what it teaches and at least one hint', () => {
    expect(MISSIONS.map((m) => m.id)).toEqual([
      'add-sensor',
      'obstacle-stop',
      'emergency-stop',
      'drive-without-controller',
      'rewire',
      'switch-led',
      'heat-lamp',
      'servo-follow',
      'doorbell',
      'parking-alarm',
      'own-driver',
      'farther-stop',
      'service-add',
      'service-refused',
      'action-goal',
      'action-cancel',
      'static-frame',
      'car-early-brake',
      'amr-red-mark',
      'drone-throttle',
      'sonar-stop',
      'quiet-sensor',
      'motor-timeout',
      'run-passes',
      'sweep-edge',
      'dropout-stop',
      'one-sensor-silent',
    ]);
    for (const mission of MISSIONS) {
      expect(mission.title).not.toBe('');
      expect(mission.goal).not.toBe('');
      expect(mission.learn).not.toBe('');
      expect(mission.hints.length).toBeGreaterThan(0);
    }
  });

  it('name the sample the robot missions start from, and only samples there are', () => {
    expect(MISSIONS.filter((m) => m.sample).map((m) => [m.id, m.sample])).toEqual([
      ['car-early-brake', 'car'],
      ['amr-red-mark', 'amr'],
      ['drone-throttle', 'drone'],
      ['run-passes', 'drive'],
      ['sweep-edge', 'drive'],
      ['dropout-stop', 'drive'],
      ['one-sensor-silent', 'drive'],
    ]);
    for (const mission of MISSIONS.filter((m) => m.sample)) {
      expect(SAMPLES.map((s) => s.id)).toContain(mission.sample);
    }
  });

  describe('add-sensor', () => {
    it('is complete once a second sensor is wired to the controller', () => {
      expect(complete('add-sensor', snapshot(deviceGraph(['front'], ['main'])))).toBe(false);
      expect(complete('add-sensor', snapshot(deviceGraph(['front', 'rear'], ['main'])))).toBe(true);
    });

    it('is not complete while the controller does not listen to the new sensor', () => {
      const graph = rewired(deviceGraph(['front', 'rear'], ['main']), 'rear', '/elsewhere', false);
      expect(complete('add-sensor', snapshot(graph))).toBe(false);
    });
  });

  describe('obstacle-stop', () => {
    const graph = deviceGraph(['front'], ['main']);

    it('is complete when a sensor reads 20 cm or less and the controller stops every motor', () => {
      const latest = { '/sensors/front/distance': fresh(distance(15)), '/motors/main/cmd_vel': fresh(twist(0)) };
      expect(complete('obstacle-stop', snapshot(graph, latest))).toBe(true);
    });

    it('is not complete while a motor still runs or the obstacle is far', () => {
      const running = { '/sensors/front/distance': fresh(distance(15)), '/motors/main/cmd_vel': fresh(twist(0.5)) };
      const far = { '/sensors/front/distance': fresh(distance(50)), '/motors/main/cmd_vel': fresh(twist(0)) };
      expect(complete('obstacle-stop', snapshot(graph, running))).toBe(false);
      expect(complete('obstacle-stop', snapshot(graph, far))).toBe(false);
    });

    it('ignores readings and commands that are no longer arriving', () => {
      const old = { '/sensors/front/distance': stale(distance(15)), '/motors/main/cmd_vel': stale(twist(0)) };
      expect(complete('obstacle-stop', snapshot(graph, old))).toBe(false);
    });

    it('needs the controller to be the one stopping the motors', () => {
      const latest = { '/sensors/front/distance': fresh(distance(15)), '/motors/main/cmd_vel': fresh(twist(0)) };
      expect(complete('obstacle-stop', snapshot(withoutController(graph), latest))).toBe(false);
    });
  });

  describe('emergency-stop', () => {
    const graph = deviceGraph(['front'], ['main']);
    const clearRoad = { '/sensors/front/distance': fresh(distance(80)), '/motors/main/cmd_vel': fresh(twist(0)) };

    it('is complete when /emergency_stop is true and the motors stop although the road is clear', () => {
      const latest = { ...clearRoad, [EMERGENCY_STOP_TOPIC]: stale({ data: true }) };
      expect(complete('emergency-stop', snapshot(graph, latest))).toBe(true);
    });

    it('is not complete after the stop was released, or when an obstacle explains the stop', () => {
      const released = { ...clearRoad, [EMERGENCY_STOP_TOPIC]: fresh({ data: false }) };
      const obstacle = {
        '/sensors/front/distance': fresh(distance(10)),
        '/motors/main/cmd_vel': fresh(twist(0)),
        [EMERGENCY_STOP_TOPIC]: fresh({ data: true }),
      };
      expect(complete('emergency-stop', snapshot(graph, released))).toBe(false);
      expect(complete('emergency-stop', snapshot(graph, obstacle))).toBe(false);
    });
  });

  describe('drive-without-controller', () => {
    const graph = deviceGraph(['front'], ['main']);

    const byHand = withGuiPublishing(withoutController(graph), '/motors/main/cmd_vel');

    it('is complete when someone else drives a motor while the controller is stopped', () => {
      const latest = { '/motors/main/cmd_vel': fresh(twist(0.3)) };
      expect(complete('drive-without-controller', snapshot(byHand, latest))).toBe(true);
    });

    it('is not complete from the last commands of a controller that was just stopped', () => {
      const lastFromController = { '/motors/main/cmd_vel': fresh(twist(0.5)) };
      expect(complete('drive-without-controller', snapshot(withoutController(graph), lastFromController))).toBe(false);
    });

    it('is not complete while the controller runs, or when the command is zero or old', () => {
      expect(complete('drive-without-controller', snapshot(graph, { '/motors/main/cmd_vel': fresh(twist(0.3)) }))).toBe(
        false,
      );
      const stopped = snapshot(byHand, { '/motors/main/cmd_vel': fresh(twist(0)) });
      const old = snapshot(byHand, { '/motors/main/cmd_vel': stale(twist(0.3)) });
      expect(complete('drive-without-controller', stopped)).toBe(false);
      expect(complete('drive-without-controller', old)).toBe(false);
    });
  });

  describe('own-driver', () => {
    const graph = deviceGraph(['front'], ['main']);
    /** A node of one's own (an external one) that reads `reads` and publishes on `publishes`. */
    const withOwnNode = (g: RosGraph, reads: string[], publishes: string[]): RosGraph => ({
      ...g,
      nodes: [...g.nodes, { name: '/my_driver', kind: 'external', publishing: publishes, subscribing: reads }],
    });
    /** The motor reads `topic` instead of its default one. */
    const motorReading = (g: RosGraph, topic: string): RosGraph => ({
      ...g,
      nodes: g.nodes.map((n) => (n.name === '/motors/main' ? { ...n, subscribing: [topic] } : n)),
    });

    it('is complete when a node of one\'s own reads a sensor and drives a motor the controller no longer drives', () => {
      const own = withOwnNode(withoutController(graph), ['/sensors/front/distance'], ['/motors/main/cmd_vel']);
      expect(complete('own-driver', snapshot(own, { '/motors/main/cmd_vel': fresh(twist(0.3)) }))).toBe(true);
    });

    it('is complete with the controller still running when the motor reads the node\'s own topic', () => {
      const own = motorReading(withOwnNode(graph, ['/sensors/front/distance'], ['/my_driver/cmd_vel']), '/my_driver/cmd_vel');
      expect(complete('own-driver', snapshot(own, { '/my_driver/cmd_vel': fresh(twist(0.3)) }))).toBe(true);
    });

    it('is not complete while the controller sends to the same topic: the commands cannot be told apart', () => {
      const own = withOwnNode(graph, ['/sensors/front/distance'], ['/motors/main/cmd_vel']);
      expect(complete('own-driver', snapshot(own, { '/motors/main/cmd_vel': fresh(twist(0.3)) }))).toBe(false);
    });

    it('is not complete for a node that sends commands without reading a sensor', () => {
      const own = withOwnNode(withoutController(graph), [], ['/motors/main/cmd_vel']);
      expect(complete('own-driver', snapshot(own, { '/motors/main/cmd_vel': fresh(twist(0.3)) }))).toBe(false);
      const byHand = withGuiPublishing(withoutController(graph), '/motors/main/cmd_vel');
      expect(complete('own-driver', snapshot(byHand, { '/motors/main/cmd_vel': fresh(twist(0.3)) }))).toBe(false);
    });

    it('is not complete when the motor is not turning: the command is zero or old', () => {
      const own = withOwnNode(withoutController(graph), ['/sensors/front/distance'], ['/motors/main/cmd_vel']);
      expect(complete('own-driver', snapshot(own, { '/motors/main/cmd_vel': fresh(twist(0)) }))).toBe(false);
      expect(complete('own-driver', snapshot(own, { '/motors/main/cmd_vel': stale(twist(0.3)) }))).toBe(false);
    });
  });

  describe('farther-stop', () => {
    const graph = deviceGraph(['front'], ['main']);
    const at = (cm: number, speed: number) => ({
      '/sensors/front/distance': fresh(distance(cm)),
      '/motors/main/cmd_vel': fresh(twist(speed)),
    });
    const threshold = (cm: number) => ({ '/safety_controller:threshold': cm });

    it('is complete when a raised threshold stops the motors for an obstacle the default would pass', () => {
      expect(complete('farther-stop', snapshot(graph, at(30, 0), threshold(40)))).toBe(true);
    });

    it('is not complete with the default threshold, or before the threshold has been read', () => {
      // Motors at 0 with a clear road and the default threshold: cruise_speed set to 0, not a farther stop.
      expect(complete('farther-stop', snapshot(graph, at(30, 0), threshold(20)))).toBe(false);
      expect(complete('farther-stop', snapshot(graph, at(30, 0)))).toBe(false);
    });

    it('is not complete for an obstacle the default threshold stops for anyway, or one beyond the new threshold', () => {
      expect(complete('farther-stop', snapshot(graph, at(15, 0), threshold(40)))).toBe(false);
      expect(complete('farther-stop', snapshot(graph, at(50, 0), threshold(40)))).toBe(false);
    });

    it('is not complete while a motor still turns, without the controller, or with the emergency stop on', () => {
      expect(complete('farther-stop', snapshot(graph, at(30, 0.5), threshold(40)))).toBe(false);
      expect(complete('farther-stop', snapshot(withoutController(graph), at(30, 0), threshold(40)))).toBe(false);
      const braked = { ...at(30, 0), [EMERGENCY_STOP_TOPIC]: fresh(on(true)) };
      expect(complete('farther-stop', snapshot(graph, braked, threshold(40)))).toBe(false);
    });
  });

  describe('action-goal and action-cancel', () => {
    const graph = withDevices(deviceGraph(['front'], ['main']), { name: '/servos/arm', subscribing: ['/servos/arm/angle'] });
    const STATUS = '/servos/arm/move/_action/status';
    // action_msgs/msg/GoalStatus: 1 accepted, 2 executing, 3 canceling, 4 succeeded, 5 canceled, 6 aborted.
    const goal = (id: string, status: number) => ({ goal_info: { goal_id: { uuid: id }, stamp: { sec: 0, nanosec: 0 } }, status });
    const statuses = (...goals: ReturnType<typeof goal>[]) => ({ status_list: goals });
    /** The first status the missions saw, and the latest one. */
    const seen = (first: ReturnType<typeof statuses>, latest: ReturnType<typeof statuses>) =>
      snapshot(graph, { [STATUS]: fresh(latest) }, {}, { [STATUS]: fresh(first) });

    it('action-goal is complete once a goal that was still going when first seen, or new since, succeeds', () => {
      expect(complete('action-goal', seen(statuses(goal('old', 4)), statuses(goal('old', 4), goal('new', 4))))).toBe(true);
      expect(complete('action-goal', seen(statuses(goal('new', 1)), statuses(goal('new', 4))))).toBe(true);
    });

    it('action-goal is not complete for a goal that had already ended when first seen, or that is still going', () => {
      // A late subscriber gets the goals of the last minutes at once: those ended before the missions looked.
      expect(complete('action-goal', seen(statuses(goal('old', 4)), statuses(goal('old', 4))))).toBe(false);
      expect(complete('action-goal', seen(statuses(), statuses(goal('new', 2))))).toBe(false);
    });

    it('action-cancel is complete once a goal ends canceled, and action-goal is not', () => {
      const canceled = seen(statuses(goal('old', 5)), statuses(goal('old', 5), goal('new', 5)));
      expect(complete('action-cancel', canceled)).toBe(true);
      expect(complete('action-goal', canceled)).toBe(false);
    });

    it('action-cancel is not complete for an old cancel, a goal on its way to being canceled, or an aborted goal', () => {
      expect(complete('action-cancel', seen(statuses(goal('old', 5)), statuses(goal('old', 5))))).toBe(false);
      expect(complete('action-cancel', seen(statuses(), statuses(goal('new', 3))))).toBe(false);
      expect(complete('action-cancel', seen(statuses(), statuses(goal('new', 6))))).toBe(false);
    });

    it('watches each servo\'s action status', () => {
      expect(watchedTopics(graph)).toContainEqual({ name: STATUS, type: 'action_msgs/msg/GoalStatusArray' });
    });
  });

  describe('static-frame', () => {
    const graph = withDevices(deviceGraph(['front'], ['main']), { name: '/servos/arm', subscribing: ['/servos/arm/angle'] });
    /** Fixed frames as /tf_static brought them: child -> parent. */
    const withFixed = (g: RosGraph, frames: Record<string, string>): MissionSnapshot => ({
      ...snapshot(g),
      staticFrames: new Map(
        Object.entries(frames).map(([child, parent]) => [child, { parent, transform: { x: 0.05, y: 0, yaw: 0 }, seenAt: 0, fixed: true }]),
      ),
    });

    it('is complete once a fixed frame hangs from a servo\'s arm or tip', () => {
      expect(complete('static-frame', withFixed(graph, { gripper: 'arm_tip' }))).toBe(true);
      expect(complete('static-frame', withFixed(graph, { camera: 'arm_arm' }))).toBe(true);
    });

    it('is not complete for a fixed frame elsewhere, under a servo that is not there, or with no fixed frame', () => {
      expect(complete('static-frame', withFixed(graph, { camera: 'base' }))).toBe(false);
      expect(complete('static-frame', withFixed(graph, { gripper: 'left_tip' }))).toBe(false);
      expect(complete('static-frame', withFixed(graph, {}))).toBe(false);
    });
  });

  describe('rewire', () => {
    const graph = deviceGraph(['front'], ['main']);

    it('is complete when a sensor publishes on its own topic name and the controller listens to it', () => {
      expect(complete('rewire', snapshot(rewired(graph, 'front', '/my_distance', true)))).toBe(true);
    });

    it('is not complete with the default wiring or while the wire is cut', () => {
      expect(complete('rewire', snapshot(graph))).toBe(false);
      expect(complete('rewire', snapshot(rewired(graph, 'front', '/my_distance', false)))).toBe(false);
    });
  });

  describe('switch-led', () => {
    const led = (input: string): Wiring => ({ name: '/leds/desk', subscribing: [input] });
    const door: Wiring = { name: '/switches/door', publishing: ['/switches/door/pressed'] };
    const base = deviceGraph(['front'], ['main']);

    it('is complete once an LED listens to a switch that is pressed', () => {
      const graph = withDevices(base, door, led('/switches/door/pressed'));
      expect(complete('switch-led', snapshot(graph, { '/switches/door/pressed': fresh(on(true)) }))).toBe(true);
    });

    it('is not complete while the switch is released, or its last message is old', () => {
      const graph = withDevices(base, door, led('/switches/door/pressed'));
      expect(complete('switch-led', snapshot(graph, { '/switches/door/pressed': fresh(on(false)) }))).toBe(false);
      expect(complete('switch-led', snapshot(graph, { '/switches/door/pressed': stale(on(true)) }))).toBe(false);
    });

    it('is not complete while the LED listens to its own topic', () => {
      const graph = withDevices(base, door, led('/leds/desk/on'));
      const latest = { '/switches/door/pressed': fresh(on(true)), '/leds/desk/on': fresh(on(true)) };
      expect(complete('switch-led', snapshot(graph, latest))).toBe(false);
    });

    it('does not count an LED lit from the topic injector', () => {
      const graph = withGuiPublishing(withDevices(base, led('/leds/desk/on')), '/leds/desk/on');
      expect(complete('switch-led', snapshot(graph, { '/leds/desk/on': fresh(on(true)) }))).toBe(false);
    });
  });

  describe('heat-lamp', () => {
    const room: Wiring = { name: '/thermometers/room', publishing: ['/thermometers/room/temperature'] };
    const hot = (input: string, output: string): Wiring => ({
      name: '/converters/hot',
      subscribing: [input],
      publishing: [output],
    });
    const led = (input: string): Wiring => ({ name: '/leds/desk', subscribing: [input] });
    const base = deviceGraph(['front'], ['main']);
    const wired = withDevices(base, room, hot('/thermometers/room/temperature', '/leds/desk/on'), led('/leds/desk/on'));

    it('is complete once thermometer -> converter -> LED is wired and the LED is lit', () => {
      expect(complete('heat-lamp', snapshot(wired, { '/leds/desk/on': fresh(on(true)) }))).toBe(true);
    });

    it('is not complete while it is not hot enough', () => {
      expect(complete('heat-lamp', snapshot(wired, { '/leds/desk/on': fresh(on(false)) }))).toBe(false);
      expect(complete('heat-lamp', snapshot(wired, { '/leds/desk/on': stale(on(true)) }))).toBe(false);
    });

    it('is not complete while the converter does not read the thermometer', () => {
      const graph = withDevices(base, room, hot('/converters/hot/input', '/leds/desk/on'), led('/leds/desk/on'));
      expect(complete('heat-lamp', snapshot(graph, { '/leds/desk/on': fresh(on(true)) }))).toBe(false);
    });

    it('is not complete while the LED is driven by something other than the converter', () => {
      const door: Wiring = { name: '/switches/door', publishing: ['/leds/desk/on'] };
      const converter = hot('/thermometers/room/temperature', '/converters/hot/output');
      const graph = withDevices(base, room, converter, door, led('/leds/desk/on'));
      expect(complete('heat-lamp', snapshot(graph, { '/leds/desk/on': fresh(on(true)) }))).toBe(false);
    });
  });

  describe('servo-follow', () => {
    const base = deviceGraph(['front'], ['main']);
    const arm = (input: string): Wiring => ({ name: '/servos/arm', subscribing: [input] });
    const reading = { '/sensors/front/distance': fresh(distance(50)) };

    it('is complete once a servo listens to a distance sensor that is sending', () => {
      const graph = withDevices(base, arm('/sensors/front/distance'));
      expect(complete('servo-follow', snapshot(graph, reading))).toBe(true);
    });

    it('is not complete while the servo listens to its own topic', () => {
      const graph = withDevices(base, arm('/servos/arm/angle'));
      expect(complete('servo-follow', snapshot(graph, reading))).toBe(false);
    });

    it('is not complete while the sensor is silent', () => {
      const graph = withDevices(base, arm('/sensors/front/distance'));
      expect(complete('servo-follow', snapshot(graph))).toBe(false);
      expect(complete('servo-follow', snapshot(graph, { '/sensors/front/distance': stale(distance(50)) }))).toBe(false);
    });

    it('does not count a servo driven from the topic injector', () => {
      const graph = withGuiPublishing(withDevices(base, arm('/servos/arm/angle')), '/servos/arm/angle');
      expect(complete('servo-follow', snapshot(graph, { '/servos/arm/angle': fresh(distance(50)) }))).toBe(false);
    });
  });

  describe('doorbell', () => {
    const base = deviceGraph(['front'], ['main']);
    const door: Wiring = { name: '/switches/door', publishing: ['/switches/door/pressed'] };
    const bell = (input: string): Wiring => ({ name: '/buzzers/bell', subscribing: [input] });
    const wired = withDevices(base, door, bell('/switches/door/pressed'));

    it('is complete once a buzzer sounds because a switch is pressed', () => {
      expect(complete('doorbell', snapshot(wired, { '/switches/door/pressed': fresh(on(true)) }))).toBe(true);
    });

    it('is not complete while the switch is released', () => {
      expect(complete('doorbell', snapshot(wired, { '/switches/door/pressed': fresh(on(false)) }))).toBe(false);
      expect(complete('doorbell', snapshot(wired, { '/switches/door/pressed': stale(on(true)) }))).toBe(false);
    });

    it('is not complete while the buzzer listens to its own topic', () => {
      const graph = withDevices(base, door, bell('/buzzers/bell/on'));
      expect(complete('doorbell', snapshot(graph, { '/switches/door/pressed': fresh(on(true)) }))).toBe(false);
    });

    it('does not count a buzzer sounded from the topic injector', () => {
      const graph = withGuiPublishing(withDevices(base, bell('/buzzers/bell/on')), '/buzzers/bell/on');
      expect(complete('doorbell', snapshot(graph, { '/buzzers/bell/on': fresh(on(true)) }))).toBe(false);
    });

    it('does not count an LED lit by the switch', () => {
      const graph = withDevices(base, door, { name: '/leds/desk', subscribing: ['/switches/door/pressed'] });
      expect(complete('doorbell', snapshot(graph, { '/switches/door/pressed': fresh(on(true)) }))).toBe(false);
    });
  });

  describe('parking-alarm', () => {
    const base = deviceGraph(['front'], ['main']);
    const near = (input: string, output: string): Wiring => ({
      name: '/converters/near',
      subscribing: [input],
      publishing: [output],
    });
    const beep = (input: string): Wiring => ({ name: '/buzzers/beep', subscribing: [input] });
    const wired = withDevices(base, near('/sensors/front/distance', '/buzzers/beep/on'), beep('/buzzers/beep/on'));
    const messages = (cm: number, sounding: boolean) => ({
      '/sensors/front/distance': fresh(distance(cm)),
      '/buzzers/beep/on': fresh(on(sounding)),
    });

    it('is complete once the buzzer sounds because the sensor reads 20 cm or less', () => {
      expect(complete('parking-alarm', snapshot(wired, messages(15, true)))).toBe(true);
      expect(complete('parking-alarm', snapshot(wired, messages(20, true)))).toBe(true);
    });

    it('is not complete while the obstacle is far and the buzzer is quiet', () => {
      expect(complete('parking-alarm', snapshot(wired, messages(50, false)))).toBe(false);
    });

    it('is not complete when the buzzer sounds while the obstacle is far, as with the condition left at "at or above"', () => {
      expect(complete('parking-alarm', snapshot(wired, messages(50, true)))).toBe(false);
    });

    it('is not complete while the converter does not read a distance sensor', () => {
      const graph = withDevices(base, near('/converters/near/input', '/buzzers/beep/on'), beep('/buzzers/beep/on'));
      expect(complete('parking-alarm', snapshot(graph, messages(15, true)))).toBe(false);
    });

    it('is not complete while the buzzer is driven by something other than the converter', () => {
      const door: Wiring = { name: '/switches/door', publishing: ['/buzzers/beep/on'] };
      const converter = near('/sensors/front/distance', '/converters/near/output');
      const graph = withDevices(base, converter, door, beep('/buzzers/beep/on'));
      expect(complete('parking-alarm', snapshot(graph, messages(15, true)))).toBe(false);
    });
  });

  it('watches what each buzzer listens to, wherever it is wired', () => {
    const graph = withDevices(deviceGraph([], []), { name: '/buzzers/bell', subscribing: ['/switches/door/pressed'] });
    expect(watchedTopics(graph)).toEqual([
      { name: EMERGENCY_STOP_TOPIC, type: 'std_msgs/msg/Bool' },
      { name: '/switches/door/pressed', type: 'std_msgs/msg/Bool' },
    ]);
  });

  it('keeps reading a sensor topic as a number when an LED or a buzzer is wired to it by mistake', () => {
    const graph = withDevices(
      deviceGraph(['front'], []),
      { name: '/buzzers/bell', subscribing: ['/sensors/front/distance'] },
      { name: '/leds/desk', subscribing: ['/sensors/front/distance'] },
    );
    expect(watchedTopics(graph)).toContainEqual({ name: '/sensors/front/distance', type: 'std_msgs/msg/Float32' });
  });

  it('watches what each LED listens to, wherever it is wired', () => {
    const graph = withDevices(
      deviceGraph([], []),
      { name: '/leds/desk', subscribing: ['/switches/door/pressed'] },
      { name: '/switches/door', publishing: ['/switches/door/pressed'] },
    );
    expect(watchedTopics(graph)).toContainEqual({ name: '/switches/door/pressed', type: 'std_msgs/msg/Bool' });
  });

  it('watches the sensors\' and motors\' topics, wherever they are wired, and /emergency_stop', () => {
    const graph = rewired(deviceGraph(['front', 'rear'], ['main']), 'rear', '/my_distance', true);
    expect(watchedTopics(graph)).toEqual([
      { name: EMERGENCY_STOP_TOPIC, type: 'std_msgs/msg/Bool' },
      { name: '/motors/main/cmd_vel', type: 'geometry_msgs/msg/Twist' },
      { name: '/motors/main/speed', type: 'std_msgs/msg/Float32' },
      { name: '/my_distance', type: 'std_msgs/msg/Float32' },
      { name: '/sensors/front/distance', type: 'std_msgs/msg/Float32' },
    ]);
  });

  it('reads the safety controller\'s threshold, sensor_timeout and stop_on_silence while the controller runs, and each motor\'s cmd_timeout', () => {
    const graph = deviceGraph(['front'], ['main']);
    expect(watchedParameters(graph)).toEqual([
      { node: '/safety_controller', name: 'threshold' },
      { node: '/safety_controller', name: 'sensor_timeout' },
      { node: '/safety_controller', name: 'stop_on_silence' },
      { node: '/motors/main', name: 'cmd_timeout' },
    ]);
    expect(watchedParameters(withoutController(graph))).toEqual([{ node: '/motors/main', name: 'cmd_timeout' }]);
  });
  describe('car-early-brake', () => {
    // The self-driving car sample: the controller drives the diff drive, a converter lights the brake lamp.
    const car = (mode = 'below') => ({
      graph: withDevices(
        withoutController(deviceGraph(['front'], [])),
        { name: '/safety_controller', kind: 'controller' as const, subscribing: ['/sensors/front/distance'], publishing: ['/diff_drives/base/cmd_vel'] } as Wiring,
        { name: '/diff_drives/base', subscribing: ['/diff_drives/base/cmd_vel'] },
        { name: '/converters/brake', subscribing: ['/sensors/front/distance'], publishing: ['/leds/brake/on'] },
        { name: '/leds/brake', subscribing: ['/leds/brake/on'] },
      ),
      parameters: { '/safety_controller:threshold': 30, '/converters/brake:mode': mode } as Record<string, ParameterValue>,
    });
    const at = (cm: number, x: number, lamp: boolean) => ({
      '/sensors/front/distance': fresh(distance(cm)),
      '/diff_drives/base/cmd_vel': fresh(twist(x)),
      '/leds/brake/on': fresh(on(lamp)),
    });

    it('is complete when the car stops and its brake lamp lights farther than 20 cm', () => {
      const { graph, parameters } = car();
      expect(complete('car-early-brake', snapshot(graph, at(25, 0, true), parameters))).toBe(true);
    });

    it('is not complete when only one of the two thresholds was raised', () => {
      const { graph, parameters } = car();
      expect(complete('car-early-brake', snapshot(graph, at(25, 0, false), parameters))).toBe(false);
      expect(complete('car-early-brake', snapshot(graph, at(25, 0.5, true), { ...parameters, '/safety_controller:threshold': 20 }))).toBe(false);
    });

    it('is not complete at 20 cm or less, where the sample already brakes', () => {
      const { graph, parameters } = car();
      expect(complete('car-early-brake', snapshot(graph, at(15, 0, true), parameters))).toBe(false);
    });

    it('needs the lamp to light when near, not when far', () => {
      const { graph, parameters } = car('above');
      expect(complete('car-early-brake', snapshot(graph, at(25, 0, true), parameters))).toBe(false);
    });

    it('watches the diff drive command and the converter mode', () => {
      const { graph } = car();
      expect(watchedTopics(graph)).toContainEqual({ name: '/diff_drives/base/cmd_vel', type: 'geometry_msgs/msg/Twist' });
      expect(watchedParameters(graph)).toContainEqual({ node: '/converters/brake', name: 'mode' });
    });
  });

  describe('amr-red-mark', () => {
    // The transport robot sample, with the learner's node turning the floor color into a distance.
    const robot = ({ ownNode = true, controllerListens = true } = {}) =>
      withDevices(
        withoutController(deviceGraph(['front'], [])),
        {
          name: '/safety_controller',
          kind: 'controller' as const,
          subscribing: ['/sensors/front/distance', EMERGENCY_STOP_TOPIC, ...(controllerListens ? ['/floor_mark/distance'] : [])],
          publishing: ['/diff_drives/base/cmd_vel'],
        } as Wiring,
        { name: '/diff_drives/base', subscribing: ['/diff_drives/base/cmd_vel'] },
        { name: '/switches/estop', publishing: [EMERGENCY_STOP_TOPIC] },
        { name: '/color_sensors/floor', publishing: ['/color_sensors/floor/color', '/color_sensors/floor/name'] },
        ...(ownNode
          ? [{ name: '/floor_mark', kind: 'external' as const, subscribing: ['/color_sensors/floor/name'], publishing: ['/floor_mark/distance'] } as Wiring]
          : []),
      );
    const seen = (color: string, x: number) => ({
      '/color_sensors/floor/name': fresh({ data: color }),
      '/diff_drives/base/cmd_vel': fresh(twist(x)),
    });

    it('is complete when a node of its own has the controller stop the robot on a red mark', () => {
      expect(complete('amr-red-mark', snapshot(robot(), seen('red', 0)))).toBe(true);
    });

    it('is not complete while the floor is not red or the robot still runs', () => {
      expect(complete('amr-red-mark', snapshot(robot(), seen('blue', 0)))).toBe(false);
      expect(complete('amr-red-mark', snapshot(robot(), seen('red', 0.5)))).toBe(false);
    });

    it('needs the node, and the controller listening to what it sends', () => {
      expect(complete('amr-red-mark', snapshot(robot({ ownNode: false }), seen('red', 0)))).toBe(false);
      expect(complete('amr-red-mark', snapshot(robot({ controllerListens: false }), seen('red', 0)))).toBe(false);
    });

    it('watches the color name as a String', () => {
      expect(watchedTopics(robot())).toContainEqual({ name: '/color_sensors/floor/name', type: 'std_msgs/msg/String' });
    });
  });

  describe('drone-throttle', () => {
    const rotors = ['front_l', 'front_r', 'rear_l', 'rear_r'];
    const drone = (inputs: (rotor: string) => string) =>
      withDevices(
        { ...deviceGraph([], []), nodes: [] },
        ...rotors.map((r) => ({
          name: `/bldc_motors/${r}`,
          subscribing: [inputs(r)],
          publishing: [`/bldc_motors/${r}/joint_states`],
        })),
      );
    const spinning = (velocity: number) =>
      Object.fromEntries(
        rotors.map((r) => [`/bldc_motors/${r}/joint_states`, fresh({ name: [`${r}_joint`], position: [1], velocity: [velocity], effort: [] })]),
      );
    const shared = drone(() => '/drone/throttle');

    it('is complete when every rotor listens to one command and turns', () => {
      expect(complete('drone-throttle', snapshot(shared, spinning(50)))).toBe(true);
    });

    it('is not complete while each rotor still has its own command, or they do not turn yet', () => {
      const own = drone((r) => `/bldc_motors/${r}/command`);
      expect(complete('drone-throttle', snapshot(own, spinning(50)))).toBe(false);
      expect(complete('drone-throttle', snapshot(shared, spinning(0)))).toBe(false);
    });

    it('watches what each rotor measures', () => {
      expect(watchedTopics(shared)).toContainEqual({ name: '/bldc_motors/rear_r/joint_states', type: 'sensor_msgs/msg/JointState' });
    });
  });

  describe('sonar-stop', () => {
    // A motor, a distance sensor far away and an ultrasonic sensor moved to `topic`.
    const robot = ({ topic = '/my_sonar', controllerListens = true } = {}) =>
      withDevices(
        {
          ...deviceGraph(['front'], ['main']),
          nodes: deviceGraph(['front'], ['main']).nodes.map((n) =>
            n.name === '/safety_controller' && controllerListens ? { ...n, subscribing: [...n.subscribing, topic] } : n,
          ),
        },
        { name: '/ultrasonics/sonar', publishing: [topic] },
      );
    const readings = ({ sonar = 0.15, front = 80, x = 0, topic = '/my_sonar' } = {}) => ({
      [topic]: fresh({ range: sonar, min_range: 0.02, max_range: 4, radiation_type: 0, field_of_view: 0.26 }),
      '/sensors/front/distance': fresh(distance(front)),
      '/motors/main/cmd_vel': fresh(twist(x)),
    });

    it('is complete when the moved ultrasonic sensor, read in metres, has the controller stop the motor', () => {
      expect(complete('sonar-stop', snapshot(robot(), readings()))).toBe(true);
    });

    it('is not complete while the obstacle is farther than the 20 cm threshold, 0.2 m, or the motor runs', () => {
      expect(complete('sonar-stop', snapshot(robot(), readings({ sonar: 0.25, x: 0 })))).toBe(false);
      expect(complete('sonar-stop', snapshot(robot(), readings({ x: 0.5 })))).toBe(false);
      // Out of range comes as null: it cannot tell near from far.
      expect(complete('sonar-stop', snapshot(robot(), readings({ sonar: null as unknown as number })))).toBe(false);
    });

    it('goes by the threshold the controller has', () => {
      expect(
        complete('sonar-stop', snapshot(robot(), readings({ sonar: 0.3 }), { '/safety_controller:threshold': 40 })),
      ).toBe(true);
    });

    it('needs the sensor moved and the controller listening to it', () => {
      const own = '/ultrasonics/sonar/range';
      expect(complete('sonar-stop', snapshot(robot({ topic: own }), readings({ topic: own })))).toBe(false);
      expect(complete('sonar-stop', snapshot(robot({ controllerListens: false }), readings()))).toBe(false);
    });

    it('is not complete when a distance sensor is what is near', () => {
      expect(complete('sonar-stop', snapshot(robot(), readings({ front: 10 })))).toBe(false);
    });

    it('watches the ultrasonic sensor as a Range, wherever it is wired', () => {
      expect(watchedTopics(robot())).toContainEqual({ name: '/my_sonar', type: 'sensor_msgs/msg/Range' });
    });
  });

  describe('quiet-sensor', () => {
    // No distance sensor left; the GUI sends distances to /my_distance, which the controller reads.
    const robot = ({ controllerListens = true, sender = 'gui' as 'gui' | 'external' } = {}) => {
      const graph = deviceGraph([], ['main']);
      return {
        ...graph,
        nodes: [
          ...graph.nodes.map((n) =>
            n.name === '/safety_controller' && controllerListens ? { ...n, subscribing: [...n.subscribing, '/my_distance'] } : n,
          ),
          { name: sender === 'gui' ? '/rosbridge_websocket' : '/my_node', kind: sender, publishing: ['/my_distance'], subscribing: [] },
        ],
        topics: [...graph.topics, { name: '/my_distance', type: 'std_msgs/msg/Float32', publishers: 1 }],
      };
    };
    const sentAgo = (ms: number, data = 80, x = 0) => ({
      '/my_distance': { message: distance(data), receivedAt: NOW - ms },
      '/motors/main/cmd_vel': fresh(twist(x)),
    });

    it('is complete when the distance the GUI sent went quiet and the controller stopped the motor', () => {
      expect(complete('quiet-sensor', snapshot(robot(), sentAgo(1_500)))).toBe(true);
    });

    it('is not complete while the distance is still coming, or the motor still runs', () => {
      expect(complete('quiet-sensor', snapshot(robot(), sentAgo(100)))).toBe(false);
      expect(complete('quiet-sensor', snapshot(robot(), sentAgo(1_500, 80, 0.5)))).toBe(false);
    });

    it('goes by the sensor_timeout the controller has', () => {
      const longer = { '/safety_controller:sensor_timeout': 2.5 };
      expect(complete('quiet-sensor', snapshot(robot(), sentAgo(1_500), longer))).toBe(false);
      expect(complete('quiet-sensor', snapshot(robot(), sentAgo(2_800), longer))).toBe(true);
    });

    it('needs the last distance to have been clear, so it is not an obstacle that stopped the motor', () => {
      expect(complete('quiet-sensor', snapshot(robot(), sentAgo(1_500, 10)))).toBe(false);
    });

    it('needs the controller to read what the GUI sends', () => {
      expect(complete('quiet-sensor', snapshot(robot({ controllerListens: false }), sentAgo(1_500)))).toBe(false);
      expect(complete('quiet-sensor', snapshot(robot({ sender: 'external' }), sentAgo(1_500)))).toBe(false);
    });

    it('is not complete when a distance sensor near by is what stops the motor', () => {
      const graph = robot();
      const withSensor = { ...graph, nodes: [...graph.nodes, { name: '/sensors/front', kind: 'device' as const, publishing: ['/sensors/front/distance'], subscribing: [] }] };
      expect(
        complete('quiet-sensor', snapshot(withSensor, { ...sentAgo(1_500), '/sensors/front/distance': fresh(distance(10)) })),
      ).toBe(false);
    });

    it('watches what the GUI sends to the controller as a Float32', () => {
      expect(watchedTopics(robot())).toContainEqual({ name: '/my_distance', type: 'std_msgs/msg/Float32' });
    });
  });

  describe('motor-timeout', () => {
    // The controller is stopped, or someone sent the motor 0.3 and then stopped sending.
    const graph = withoutController(deviceGraph([], ['main']));
    const quietFor = (ms: number, { commanded = 0.3, turning = 0 } = {}) => ({
      '/motors/main/cmd_vel': { message: twist(commanded), receivedAt: NOW - ms },
      '/motors/main/speed': fresh(distance(turning)),
    });
    const timeout = (seconds: number) => ({ '/motors/main:cmd_timeout': seconds });

    it('is complete when the motor, given longer than 0.5 s, stopped by itself after its last command', () => {
      expect(complete('motor-timeout', snapshot(graph, quietFor(2_500), timeout(2)))).toBe(true);
    });

    it('is not complete before the motor\'s time is up, or while it still turns', () => {
      expect(complete('motor-timeout', snapshot(graph, quietFor(1_500), timeout(2)))).toBe(false);
      expect(complete('motor-timeout', snapshot(graph, quietFor(2_500, { turning: 0.3 }), timeout(2)))).toBe(false);
    });

    it('needs the motor\'s time changed from 0.5 s, or stopping the controller in mission 4 would already count', () => {
      expect(complete('motor-timeout', snapshot(graph, quietFor(2_500)))).toBe(false);
      expect(complete('motor-timeout', snapshot(graph, quietFor(2_500), timeout(0.5)))).toBe(false);
      expect(complete('motor-timeout', snapshot(graph, quietFor(2_500), timeout(0)))).toBe(false);
    });

    it('needs the last command to have said go, so it was not told to stop', () => {
      expect(complete('motor-timeout', snapshot(graph, quietFor(2_500, { commanded: 0 }), timeout(2)))).toBe(false);
    });

    it('watches what each motor says it really turns at', () => {
      expect(watchedTopics(graph)).toContainEqual({ name: '/motors/main/speed', type: 'std_msgs/msg/Float32' });
    });
  });
});

describe('service missions', () => {
  const ADD = '/device_manager/add_device';
  const call = (request: Record<string, unknown>, response: unknown, service = ADD): ServiceCall => ({ service, request, response });
  const added = call({ kind: 'sensor', name: 'rear' }, { success: true, message: 'added sensor rear' });
  const refused = call({ kind: 'sensor', name: 'front' }, { success: false, message: 'sensor "front" already exists' });
  const after = (sensors: string[], ...calls: ServiceCall[]) => snapshot(deviceGraph(sensors, ['main']), {}, {}, {}, calls);

  describe('service-add', () => {
    it('is complete once a sensor that a service call added is in the graph', () => {
      expect(complete('service-add', after(['front', 'rear'], added))).toBe(true);
    });

    it('is not complete before the sensor shows up, or when it was added with the button', () => {
      expect(complete('service-add', after(['front'], added))).toBe(false);
      expect(complete('service-add', after(['front', 'rear']))).toBe(false);
    });

    it('is not complete when the call was refused, though a sensor of that name is there', () => {
      expect(complete('service-add', after(['front'], refused))).toBe(false);
    });

    it('needs a distance sensor, added by add_device', () => {
      const motor = call({ kind: 'motor', name: 'main' }, { success: true, message: '' });
      const removed = call({ kind: 'sensor', name: 'front' }, { success: true, message: '' }, '/device_manager/remove_device');
      expect(complete('service-add', after(['front'], motor, removed))).toBe(false);
    });
  });

  describe('service-refused', () => {
    it('is complete once add_device answered that it did not add the device', () => {
      expect(complete('service-refused', after(['front'], refused))).toBe(true);
      expect(complete('service-refused', after(['front'], refused, added))).toBe(true);
    });

    it('is not complete while every call was granted, or another service refused', () => {
      const other = call({}, { success: false, message: 'no' }, '/my_node/reset');
      expect(complete('service-refused', after(['front']))).toBe(false);
      expect(complete('service-refused', after(['front', 'rear'], added, other))).toBe(false);
    });
  });
});

describe('missions in the driving world', () => {
  const front: SensorFacts = { kind: 'ultrasonic', name: 'front', delay: 0.2, dropout: 0, dropoutDuration: 0, isSilent: true };
  const lossy: SensorFacts = { ...front, dropout: 0.3, dropoutDuration: 1 };
  const facts = (changes: Partial<TrialFacts> = {}): TrialFacts => ({ threshold: 60, maxAcceleration: 0.5, sensors: [front], ...changes });
  const runs = (verdict: Verdict, count: number) => Array.from({ length: count }, () => ({ verdict, lowest: 0.1, seconds: 3, distance: 1 }));
  const trial = (changes: Partial<Trial> = {}): Trial => ({
    id: 1,
    startedAt: new Date(0),
    settings: { base: 'rover', count: 10, minGap: 0, timeLimit: 20, goal: 'stop' },
    conditions: [],
    facts: facts(),
    runs: runs('pass', 10),
    state: 'done',
    reason: null,
    ...changes,
  });
  const after = (...tests: (Trial | Sweep)[]): MissionSnapshot => ({ ...snapshot(deviceGraph([], [])), tests });

  describe('run-passes', () => {
    const done = (changes?: Partial<Trial>) => complete('run-passes', after(trial(changes)));

    it('is complete once ten runs or more all passed', () => {
      expect(done()).toBe(true);
      expect(complete('run-passes', after())).toBe(false);
      expect(done({ runs: runs('pass', 9) })).toBe(false);
      expect(done({ runs: [...runs('pass', 10), ...runs('hit', 1)] })).toBe(false);
      expect(done({ state: 'stopped' })).toBe(false);
    });

    it('asks for runs that stopped, not for those that only kept going until the time was up', () => {
      expect(done({ settings: { ...trial().settings, goal: 'go' } })).toBe(false);
    });

    it('needs the delay and the acceleration limit of the sample, as without them any distance would do', () => {
      expect(done({ facts: facts({ maxAcceleration: 0 }) })).toBe(false);
      expect(done({ facts: facts({ maxAcceleration: 1 }) })).toBe(false);
      expect(done({ facts: facts({ sensors: [{ ...front, delay: 0 }] }) })).toBe(false);
      expect(done({ facts: null })).toBe(false);
    });
  });

  describe('sweep-edge', () => {
    const sweep = (verdicts: [Verdict, number][], changes: Partial<Sweep> = {}): Sweep => ({
      startedAt: new Date(0),
      settings: trial().settings,
      parameter: 'threshold',
      values: verdicts.map((_, i) => i),
      steps: verdicts.map(([verdict, count], i) => ({ value: i, trial: trial({ runs: runs(verdict, count) }) })),
      state: 'done',
      reason: null,
      ...changes,
    });
    const done = (...args: Parameters<typeof sweep>) => complete('sweep-edge', after(sweep(...args)));

    it('is complete once some distance hit and another passed every time, each tried three times', () => {
      expect(done([['hit', 3], ['pass', 3]])).toBe(true);
      expect(done([['pass', 3], ['pass', 3]])).toBe(false);
      expect(done([['hit', 3], ['hit', 3]])).toBe(false);
      expect(done([['hit', 3], ['pass', 2]])).toBe(false);
    });

    it('counts neither one that was stopped, nor one of the timeout, nor a trial', () => {
      expect(done([['hit', 3], ['pass', 3]], { state: 'stopped' })).toBe(false);
      expect(done([['hit', 3], ['pass', 3]], { parameter: 'sensor_timeout' })).toBe(false);
      expect(complete('sweep-edge', after(trial()))).toBe(false);
    });
  });

  describe('dropout-stop', () => {
    const done = (changes: Partial<TrialFacts>, more: Partial<Trial> = {}) =>
      complete('dropout-stop', after(trial({ facts: facts(changes), ...more })));

    it('is complete once ten runs pass though 30% is lost for a second at a time', () => {
      expect(done({ sensors: [lossy] })).toBe(true);
      expect(done({ sensors: [lossy] }, { runs: [...runs('pass', 9), ...runs('hit', 1)] })).toBe(false);
    });

    it('needs the stop distance left at 60 cm or less, and the readings lost as asked', () => {
      expect(done({ sensors: [lossy], threshold: 95 })).toBe(false);
      expect(done({ sensors: [lossy], threshold: null })).toBe(false);
      expect(done({ sensors: [front] })).toBe(false);
      expect(done({ sensors: [{ ...lossy, dropout: 0.1 }] })).toBe(false);
      expect(done({ sensors: [{ ...lossy, dropoutDuration: 0.5 }] })).toBe(false);
      expect(done({ sensors: [{ ...lossy, isSilent: false }] })).toBe(false);
    });

    it('does not count a LiDAR, which the controller does not read, nor a second sensor that loses nothing', () => {
      expect(done({ sensors: [front, { ...lossy, kind: 'lidar', name: 'top' }] })).toBe(false);
      expect(done({ sensors: [lossy, { ...front, name: 'spare' }] })).toBe(false);
      expect(done({ sensors: [lossy, { ...front, kind: 'lidar', name: 'top' }] })).toBe(true);
    });
  });

  describe('one-sensor-silent', () => {
    const FRONT = '/ultrasonics/front/range';
    const REAR = '/ultrasonics/rear/range';
    const CMD = '/diff_drives/rover/cmd_vel';
    const bare = deviceGraph([], []);
    const graph = withDevices(
      { ...bare, nodes: bare.nodes.map((n) => (n.name === '/safety_controller' ? { ...n, publishing: [CMD], subscribing: [FRONT, REAR] } : n)) },
      { name: '/ultrasonics/front', publishing: [FRONT] },
      { name: '/ultrasonics/rear', publishing: [REAR] },
      { name: '/diff_drives/rover', subscribing: [CMD] },
    );
    const range = (metres: number | null) => ({ range: metres });
    const seen = { [FRONT]: stale(range(0.8)), [REAR]: fresh(range(2.9)), [CMD]: fresh(twist(0)) };
    const stops = { '/safety_controller:stop_on_silence': true, '/safety_controller:threshold': 60 };
    const done = (latest: Record<string, Sample> = {}, parameters: Record<string, ParameterValue> = {}) =>
      complete('one-sensor-silent', snapshot(graph, { ...seen, ...latest }, { ...stops, ...parameters }));

    it('is complete once a silent sensor stops the base though the other one sees far', () => {
      expect(done()).toBe(true);
      expect(done({ [REAR]: fresh(range(null)) })).toBe(true);
    });

    it('needs the controller to stop for it, and nothing else to have stopped the base', () => {
      expect(done({}, { '/safety_controller:stop_on_silence': false })).toBe(false);
      expect(done({ [CMD]: fresh(twist(0.5)) })).toBe(false);
      expect(done({ [FRONT]: fresh(range(0.8)) })).toBe(false);
      expect(done({ [REAR]: fresh(range(0.4)) })).toBe(false);
      expect(done({ [REAR]: stale(range(2.9)) })).toBe(false);
      expect(done({ [EMERGENCY_STOP_TOPIC]: fresh({ data: true }) })).toBe(false);
    });

    it('goes by what is set when the sensor was silent before the missions looked, but not by one just added', () => {
      const unheard = { ...seen };
      delete (unheard as Partial<typeof seen>)[FRONT];
      const look = (dropout: number) =>
        complete('one-sensor-silent', snapshot(graph, unheard, { ...stops, '/ultrasonics/front:dropout': dropout }));
      expect(look(1)).toBe(true);
      expect(look(0)).toBe(false);
    });

    it('reads what that takes', () => {
      expect(watchedParameters(graph)).toEqual(
        expect.arrayContaining([
          { node: '/safety_controller', name: 'stop_on_silence' },
          { node: '/ultrasonics/front', name: 'dropout' },
        ]),
      );
    });
  });
});

describe('MISSION_GROUPS', () => {
  it('puts every mission in one group, in the order of MISSIONS', () => {
    expect(MISSION_GROUPS.flatMap((g) => g.missions)).toEqual(MISSIONS.map((m) => m.id));
  });

  it('follows the chapters of the slide deck\'s mission list, and has one more for the driving world', () => {
    expect(MISSION_GROUPS.map((g) => [g.title, g.missions.length])).toEqual([
      ['トピックの基本', 5],
      ['デバイスを組み合わせる', 5],
      ['ワークベンチを使う', 7],
      ['サンプルと応用', 6],
      ['走行環境で試す', 4],
    ]);
  });
});
