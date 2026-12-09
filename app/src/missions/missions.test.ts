import { describe, expect, it } from 'vitest';
import type { RosGraph } from '../ros/rosGraph';
import { deviceGraph } from '../test/rosGraphFixtures';
import { EMERGENCY_STOP_TOPIC, MISSIONS, missionById, watchedTopics, type MissionSnapshot, type Sample } from './missions';

const NOW = 100_000;
const fresh = (message: unknown): Sample => ({ message, receivedAt: NOW - 100 });
const stale = (message: unknown): Sample => ({ message, receivedAt: NOW - 5_000 });
const distance = (data: number) => ({ data });
const twist = (x: number) => ({ linear: { x, y: 0, z: 0 }, angular: { x: 0, y: 0, z: 0 } });

function snapshot(graph: RosGraph, latest: Record<string, Sample> = {}): MissionSnapshot {
  return { graph, latest: new Map(Object.entries(latest)), now: NOW };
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

describe('missions', () => {
  it('are five, each with a goal, what it teaches and at least one hint', () => {
    expect(MISSIONS.map((m) => m.id)).toEqual([
      'add-sensor',
      'obstacle-stop',
      'emergency-stop',
      'drive-without-controller',
      'rewire',
    ]);
    for (const mission of MISSIONS) {
      expect(mission.title).not.toBe('');
      expect(mission.goal).not.toBe('');
      expect(mission.learn).not.toBe('');
      expect(mission.hints.length).toBeGreaterThan(0);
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

  it('watches the sensors\' and motors\' topics, wherever they are wired, and /emergency_stop', () => {
    const graph = rewired(deviceGraph(['front', 'rear'], ['main']), 'rear', '/my_distance', true);
    expect(watchedTopics(graph)).toEqual([
      { name: EMERGENCY_STOP_TOPIC, type: 'std_msgs/msg/Bool' },
      { name: '/motors/main/cmd_vel', type: 'geometry_msgs/msg/Twist' },
      { name: '/my_distance', type: 'std_msgs/msg/Float32' },
      { name: '/sensors/front/distance', type: 'std_msgs/msg/Float32' },
    ]);
  });
});
