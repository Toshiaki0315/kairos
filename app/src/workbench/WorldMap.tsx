import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { MessageTypes, type LaserScanMessage, type RangeMessage } from '../ros/graph';
import type { RosClient } from '../ros/types';
import { BODY_RADIUS, clampPillar, ROOM_HALF_X, ROOM_HALF_Y, type Pillar, type Pose, type Run } from './drivingWorld';
import type { MountedSensor } from './useMountedSensors';

/** Room (m) the drawing leaves around the walls. */
const MARGIN = 0.1;
const WIDTH = 2 * (ROOM_HALF_X + MARGIN);
const HEIGHT = 2 * (ROOM_HALF_Y + MARGIN);
/** Dragging and the arrow keys place a pillar on this grid (m). */
const GRID = 0.05;

const degrees = (radians: number) => (radians * 180) / Math.PI;
const toGrid = (value: number) => Math.round(value / GRID) * GRID;
/** Where a pose is in the drawing: +x is right as in the room, and +y is up. */
const placed = (pose: Pose) => `translate(${pose.x} ${0 - pose.y}) rotate(${0 - degrees(pose.yaw)})`;
const path = (trail: Pose[]) => trail.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(3)} ${(-p.y).toFixed(3)}`).join(' ');

/** The point of the room (m) under the mouse. The drawing keeps its shape, in the middle of its box. */
function roomPoint(svg: SVGSVGElement, event: { clientX: number; clientY: number }): { x: number; y: number } {
  const box = svg.getBoundingClientRect();
  const scale = Math.min(box.width / WIDTH, box.height / HEIGHT) || 1;
  return {
    x: (event.clientX - box.left - box.width / 2) / scale,
    y: -(event.clientY - box.top - box.height / 2) / scale,
  };
}

/** Sensors send ten times a second; one that was silent for this long (ms) has stopped for now. */
const OLD_MS = 500;

/** The newest message of a sensor, and whether it is old; one of an older topic does not count. */
function useLatest<T>(client: RosClient, topic: string, type: string): { message: T; isOld: boolean } | null {
  const [latest, setLatest] = useState<{ topic: string; message: T; isOld: boolean } | null>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = client.subscribe<T>(topic, type, (message) => {
      clearTimeout(timer);
      setLatest({ topic, message, isOld: false });
      timer = setTimeout(() => setLatest({ topic, message, isOld: true }), OLD_MS);
    });
    return () => {
      clearTimeout(timer);
      unsubscribe();
    };
  }, [client, topic, type]);
  return latest?.topic === topic ? latest : null;
}

/** Where the beams of a LiDAR ended, seen from the base it is on: a dot each. */
function ScanPoints({ client, sensor }: { client: RosClient; sensor: MountedSensor }) {
  const latest = useLatest<LaserScanMessage>(client, sensor.topic, MessageTypes.laserScan);
  if (!latest) return null;
  const scan = latest.message;
  const { angle_min: first, angle_increment: step } = scan;
  const dots = scan.ranges.map((range, i) => {
    if (range === null || first === null || step === null) return '';
    const angle = first + i * step;
    const along = (value: number) => (Math.round(value * 1000) / 1000 + 0).toFixed(3);
    // A line of no length with round ends is a dot.
    return `M${along(range * Math.cos(angle))} ${along(-range * Math.sin(angle))}h0`;
  });
  return <path className={`world-scan${latest.isOld ? ' old' : ''}`} data-testid={`world-scan-${sensor.name}`} d={dots.join('')} />;
}

/**
 * The cone an ultrasonic sensor looks in, from the edge of its base to what it measured. Out of
 * range there is none: too near and too far both reach the app as null.
 */
function SonarCone({ client, sensor }: { client: RosClient; sensor: MountedSensor }) {
  const latest = useLatest<RangeMessage>(client, sensor.topic, MessageTypes.range);
  if (!latest) return null;
  const { range: reach, field_of_view: width } = latest.message;
  if (reach === null || width === null) return null;
  const half = width / 2;
  const [x, y] = [reach * Math.cos(half), reach * Math.sin(half)];
  return (
    <path
      className={`world-cone${latest.isOld ? ' old' : ''}`}
      data-testid={`world-cone-${sensor.name}`}
      transform={`rotate(${0 - sensor.angle}) translate(${BODY_RADIUS} 0)`}
      d={`M0 0L${x} ${-y}A${reach} ${reach} 0 0 1 ${x} ${y}Z`}
    />
  );
}

export interface WorldMapProps {
  client: RosClient;
  pillars: Pillar[];
  onMovePillar: (index: number, pillar: Pillar) => void;
  disabled: boolean;
  bases: readonly string[];
  runs: Record<string, Run>;
  sensors: MountedSensor[];
  /** Whether to draw what the sensors see. */
  showSensors: boolean;
  /** A recorded run, drawn beside the one now: what its bases did, and the pillars there were. */
  replay?: { runs: Record<string, Run>; pillars: Pillar[] };
}

/**
 * The room seen from above: the pillars, which can be dragged or moved with the arrow keys, and
 * each base where it really is, where its odometry has it, and the way it went.
 */
export function WorldMap({ client, pillars, onMovePillar, disabled, bases, runs, sensors, showSensors, replay }: WorldMapProps) {
  const svg = useRef<SVGSVGElement>(null);
  // Which pillar is held, and how far from its centre.
  const held = useRef<{ index: number; dx: number; dy: number } | null>(null);

  const hold = (event: PointerEvent, index: number) => {
    if (disabled || !svg.current) return;
    const at = roomPoint(svg.current, event);
    held.current = { index, dx: pillars[index].x - at.x, dy: pillars[index].y - at.y };
    // Keeps the moves coming when the mouse leaves the drawing.
    svg.current.setPointerCapture?.(event.pointerId);
  };
  const move = (event: PointerEvent) => {
    const grip = held.current;
    if (!grip || !svg.current || !pillars[grip.index]) return;
    const at = roomPoint(svg.current, event);
    const pillar = pillars[grip.index];
    const next = clampPillar({ ...pillar, x: toGrid(at.x + grip.dx), y: toGrid(at.y + grip.dy) });
    if (next.x !== pillar.x || next.y !== pillar.y) onMovePillar(grip.index, next);
  };
  const letGo = () => {
    held.current = null;
  };
  const nudge = (event: KeyboardEvent, index: number) => {
    const steps: Record<string, [number, number]> = {
      ArrowRight: [GRID, 0],
      ArrowLeft: [-GRID, 0],
      ArrowUp: [0, GRID],
      ArrowDown: [0, -GRID],
    };
    const step = steps[event.key];
    if (disabled || !step) return;
    // The arrow keys would scroll the panel as well.
    event.preventDefault();
    const pillar = pillars[index];
    onMovePillar(index, clampPillar({ ...pillar, x: pillar.x + step[0], y: pillar.y + step[1] }));
  };

  const base = (name: string): ReactNode => {
    const run = runs[name];
    if (!run) return null;
    const touching = run.gap !== null && run.gap <= 0;
    return (
      <g key={name}>
        <path className="world-trail" d={path(run.trail)} />
        {run.odom && (
          <g className="world-odom" data-testid={`world-odom-${name}`} transform={placed(run.odom)}>
            <circle r={BODY_RADIUS} />
            <path d={`M0 0H${BODY_RADIUS}`} />
          </g>
        )}
        {run.truth && (
          <g data-testid={`world-base-${name}`} transform={placed(run.truth)}>
            {showSensors &&
              sensors
                .filter((sensor) => sensor.base === name)
                .map((sensor) =>
                  sensor.kind === 'lidar' ? (
                    <ScanPoints key={`lidar ${sensor.name}`} client={client} sensor={sensor} />
                  ) : (
                    <SonarCone key={`ultrasonic ${sensor.name}`} client={client} sensor={sensor} />
                  ),
                )}
            <circle className={`world-base${touching ? ' touching' : ''}`} r={BODY_RADIUS} />
            <path className="world-heading" d={`M0 0H${BODY_RADIUS}`} />
          </g>
        )}
      </g>
    );
  };

  return (
    <svg
      ref={svg}
      className="world-map"
      viewBox={`${-WIDTH / 2} ${-HEIGHT / 2} ${WIDTH} ${HEIGHT}`}
      role="group"
      aria-label="上から見た部屋"
      onPointerMove={move}
      onPointerUp={letGo}
      onPointerCancel={letGo}
    >
      <rect className="world-room" x={-ROOM_HALF_X} y={-ROOM_HALF_Y} width={2 * ROOM_HALF_X} height={2 * ROOM_HALF_Y} />
      <path className="world-start" d="M-0.08 0H0.08M0 -0.08V0.08" />
      {pillars.map((pillar, i) => (
        <circle
          key={i}
          className="world-pillar"
          cx={pillar.x}
          cy={-pillar.y}
          r={pillar.radius}
          role="button"
          tabIndex={disabled ? -1 : 0}
          aria-label={`柱 ${i + 1}（x ${pillar.x.toFixed(2)} m・y ${pillar.y.toFixed(2)} m・半径 ${pillar.radius.toFixed(2)} m）`}
          onPointerDown={(event) => hold(event, i)}
          onKeyDown={(event) => nudge(event, i)}
        />
      ))}
      {bases.map(base)}
      {replay && (
        <g className="world-replay">
          {replay.pillars.map(({ x, y, radius }, i) => (
            <circle key={i} className="then" data-testid={`world-replay-pillar-${i + 1}`} cx={x} cy={-y} r={radius} />
          ))}
          {Object.entries(replay.runs).map(([name, { truth, trail }]) => (
            <g key={name}>
              <path d={path(trail)} />
              {truth && (
                <g data-testid={`world-replay-${name}`} transform={placed(truth)}>
                  <circle r={BODY_RADIUS} />
                  <path d={`M0 0H${BODY_RADIUS}`} />
                </g>
              )}
            </g>
          ))}
        </g>
      )}
    </svg>
  );
}
