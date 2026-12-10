import { describe, expect, it } from 'vitest';
import { MAX_EVENTS, lanes, nodeRole, record, EMPTY_TIMELINE, type Timeline } from './timeline';

const at = (timeline: Timeline) => timeline.events.map((e) => `${e.time} ${e.kind} ${e.node}`);

describe('record', () => {
  it('notes the nodes already running when the graph is first seen', () => {
    const timeline = record(EMPTY_TIMELINE, ['/sensors/front', '/device_manager'], 1000);

    expect(at(timeline)).toEqual(['1000 present /device_manager', '1000 present /sensors/front']);
  });

  it('notes nodes that started and nodes that ended since the last look', () => {
    let timeline = record(EMPTY_TIMELINE, ['/sensors/front'], 1000);
    timeline = record(timeline, ['/sensors/front', '/sensors/rear'], 2000);
    timeline = record(timeline, ['/sensors/rear'], 3000);

    expect(at(timeline)).toEqual(['1000 present /sensors/front', '2000 started /sensors/rear', '3000 stopped /sensors/front']);
  });

  it('returns the same timeline when nothing changed', () => {
    const timeline = record(EMPTY_TIMELINE, ['/sensors/front'], 1000);
    expect(record(timeline, ['/sensors/front'], 2000)).toBe(timeline);
  });

  it('counts a node that comes back as started again', () => {
    let timeline = record(EMPTY_TIMELINE, ['/a'], 0);
    timeline = record(timeline, [], 1000);
    timeline = record(timeline, ['/a'], 2000);

    expect(at(timeline)).toEqual(['0 present /a', '1000 stopped /a', '2000 started /a']);
  });

  it('lists what started first when several things change at once', () => {
    let timeline = record(EMPTY_TIMELINE, ['/a'], 0);
    timeline = record(timeline, ['/c', '/b'], 1000);

    expect(at(timeline)).toEqual(['0 present /a', '1000 started /b', '1000 started /c', '1000 stopped /a']);
  });

  it('keeps only the newest events, but still knows which nodes are running', () => {
    let timeline = EMPTY_TIMELINE;
    for (let i = 0; i < MAX_EVENTS + 10; i++) timeline = record(timeline, [`/n${i}`], i);

    expect(timeline.events).toHaveLength(MAX_EVENTS);
    expect(timeline.events.at(-1)).toMatchObject({ kind: 'stopped', node: `/n${MAX_EVENTS + 8}` });
    expect(timeline.running).toEqual([`/n${MAX_EVENTS + 9}`]);
  });
});

describe('lanes', () => {
  it('gives every node a bar from when it started to when it ended, or to now', () => {
    let timeline = record(EMPTY_TIMELINE, ['/a'], 0);
    timeline = record(timeline, ['/a', '/b'], 2000);
    timeline = record(timeline, ['/b'], 6000);

    expect(lanes(timeline, 10_000)).toEqual([
      { node: '/a', bars: [{ start: 0, end: 6000, running: false, sinceBefore: true }] },
      { node: '/b', bars: [{ start: 2000, end: 10_000, running: true, sinceBefore: false }] },
    ]);
  });

  it('gives a node that came back a second bar on the same lane', () => {
    let timeline = record(EMPTY_TIMELINE, ['/a'], 0);
    timeline = record(timeline, [], 1000);
    timeline = record(timeline, ['/a'], 3000);

    expect(lanes(timeline, 4000)[0].bars).toEqual([
      { start: 0, end: 1000, running: false, sinceBefore: true },
      { start: 3000, end: 4000, running: true, sinceBefore: false },
    ]);
  });

  it('orders the lanes by when each node was first seen, then by name', () => {
    let timeline = record(EMPTY_TIMELINE, ['/z', '/y'], 0);
    timeline = record(timeline, ['/z', '/y', '/a'], 1000);

    expect(lanes(timeline, 2000).map((lane) => lane.node)).toEqual(['/y', '/z', '/a']);
  });

  it('starts a bar at the oldest event kept when its beginning was dropped', () => {
    const timeline: Timeline = { running: [], events: [{ time: 500, kind: 'stopped', node: '/a' }] };

    expect(lanes(timeline, 1000)).toEqual([{ node: '/a', bars: [{ start: 500, end: 500, running: false, sinceBefore: true }] }]);
  });
});

describe('nodeRole', () => {
  it.each([
    ['/sensors/front', 'デバイス'],
    ['/servos/arm', 'デバイス'],
    ['/safety_controller', '制御'],
    ['/device_manager', '基盤'],
    ['/graph_inspector', '基盤'],
    ['/rosbridge_websocket', '基盤'],
    ['/rosapi', '基盤'],
    ['/my_node', '外部'],
  ])('%s is %s', (node, role) => {
    expect(nodeRole(node)).toBe(role);
  });
});
