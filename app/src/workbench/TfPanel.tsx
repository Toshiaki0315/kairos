import { useEffect, useRef, useState } from 'react';
import {
  TF_MESSAGE_TYPE,
  TF_STATIC_TOPIC,
  TF_TOPIC,
  applyTfMessage,
  frameNames,
  lookup,
  pruneStale,
  toDegrees,
  treeRows,
  type TfMessage,
  type TfTree,
  type Transform2D,
} from '../ros/tf';
import type { RosClient } from '../ros/types';

export interface TfPanelProps {
  client: RosClient;
  connected: boolean;
}

/** How often what arrived on /tf is taken into the view (the servos publish at 10 Hz each). */
export const REFRESH_MS = 200;

const EMPTY: TfTree = new Map();
const metres = (value: number) => `${(Math.abs(value) < 0.0005 ? 0 : value).toFixed(3)} m`;
const degrees = (yaw: number) => `${(Math.abs(toDegrees(yaw)) < 0.05 ? 0 : toDegrees(yaw)).toFixed(1)}°`;

/**
 * Shows the coordinate frames published on /tf: the tree they form, where one frame is seen
 * from another, and a drawing from above. The transform between two frames is worked out here,
 * by going up the tree from both, which is what tf2's lookup_transform does.
 */
export function TfPanel({ client, connected }: TfPanelProps) {
  const [tree, setTree] = useState<TfTree>(EMPTY);
  const [fromChoice, setFromChoice] = useState('');
  const [toChoice, setToChoice] = useState('');
  const latest = useRef<TfTree>(EMPTY);

  useEffect(() => {
    if (!connected) return;
    const unsubscribe = client.subscribe<TfMessage>(TF_TOPIC, TF_MESSAGE_TYPE, (message) => {
      latest.current = applyTfMessage(latest.current, message, Date.now());
    });
    const unsubscribeStatic = client.subscribe<TfMessage>(
      TF_STATIC_TOPIC,
      TF_MESSAGE_TYPE,
      (message) => {
        latest.current = applyTfMessage(latest.current, message, Date.now(), true);
      },
      { latched: true },
    );
    const timer = setInterval(() => {
      latest.current = pruneStale(latest.current, Date.now());
      setTree(latest.current);
    }, REFRESH_MS);
    return () => {
      unsubscribe();
      unsubscribeStatic();
      clearInterval(timer);
      // Without a connection nothing keeps the frames up to date.
      latest.current = EMPTY;
      setTree(EMPTY);
    };
  }, [client, connected]);

  const names = frameNames(tree);
  const rows = treeRows(tree);
  // A choice is kept while its frame exists; otherwise: from the first root to the first tip.
  const from = names.includes(fromChoice) ? fromChoice : (rows[0]?.frame ?? '');
  const to = names.includes(toChoice)
    ? toChoice
    : (names.find((name) => name.endsWith('_tip')) ?? rows.at(-1)?.frame ?? '');
  const transform = lookup(tree, from, to);

  if (names.length === 0) {
    return (
      <p className="console-notice">
        座標系はまだ流れていません。Emulator でサーボを追加すると、base → &lt;名前&gt;_arm → &lt;名前&gt;_tip が /tf に流れます。動かない座標系（/tf_static）も、ここに並びます。
      </p>
    );
  }

  return (
    <div className="tf-panel">
      <div className="tf-tree">
        <span className="action-caption">座標系の木</span>
        <ul aria-label="座標系の木">
          {rows.map(({ frame, depth }) => (
            <li key={frame} data-depth={depth} style={{ paddingLeft: depth * 16 }}>
              {frame}
              {tree.get(frame)?.fixed && <span className="tf-fixed">（固定）</span>}
            </li>
          ))}
        </ul>
      </div>
      <div className="tf-lookup">
        <div className="injector-target">
          <label>
            どこから
            <select aria-label="基準の座標系" value={from} onChange={(e) => setFromChoice(e.target.value)}>
              {names.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </label>
          <label>
            どこを
            <select aria-label="見る座標系" value={to} onChange={(e) => setToChoice(e.target.value)}>
              {names.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </label>
        </div>
        {transform ? (
          <>
            <div className="tf-values">
              <span data-testid="tf-x">x: {metres(transform.x)}</span>
              <span data-testid="tf-y">y: {metres(transform.y)}</span>
              <span data-testid="tf-yaw">向き: {degrees(transform.yaw)}</span>
            </div>
            <p className="node-editor-about">
              {from} から見ると、{to} は x {metres(transform.x)}、y {metres(transform.y)} の位置にあり、{degrees(transform.yaw)}{' '}
              回っています。
            </p>
          </>
        ) : (
          <p className="console-notice">
            {from} と {to} は、親子の関係でつながっていないので、変換を求められません。
          </p>
        )}
      </div>
      <TopView tree={tree} from={from} highlighted={to} />
    </div>
  );
}

const VIEW = 100;
const AXIS = 14;
const LABEL_LINE = 9;

/** The frames drawn from above, in the axes of `from`: x to the right, y up. */
function TopView({ tree, from, highlighted }: { tree: TfTree; from: string; highlighted: string }) {
  const poses = new Map<string, Transform2D>();
  for (const name of frameNames(tree)) {
    const pose = lookup(tree, from, name);
    if (pose) poses.set(name, pose);
  }
  const reach = Math.max(0.12, ...[...poses.values()].flatMap((p) => [Math.abs(p.x), Math.abs(p.y)]));
  const scale = (VIEW - 28) / reach;
  const at = (pose: Transform2D) => ({ x: pose.x * scale, y: -pose.y * scale });
  // Frames often share a place (every arm frame sits on the base): their names go in a column.
  const namesAt = new Map<string, number>();
  const labelLine = (pose: Transform2D) => {
    const { x, y } = at(pose);
    const place = `${Math.round(x)},${Math.round(y)}`;
    const line = namesAt.get(place) ?? 0;
    namesAt.set(place, line + 1);
    return line;
  };

  return (
    <svg className="tf-view" role="img" aria-label="上から見た図" viewBox={`${-VIEW} ${-VIEW} ${VIEW * 2} ${VIEW * 2}`}>
      {[...poses].map(([name]) => {
        const parent = tree.get(name)?.parent;
        const parentPose = parent === undefined ? undefined : poses.get(parent);
        if (!parentPose) return null;
        const a = at(parentPose);
        const b = at(poses.get(name)!);
        return <line key={`link-${name}`} className="tf-link" x1={a.x} y1={a.y} x2={b.x} y2={b.y} />;
      })}
      {[...poses].map(([name, pose]) => {
        const { x, y } = at(pose);
        const cos = Math.cos(pose.yaw) * AXIS;
        const sin = Math.sin(pose.yaw) * AXIS;
        return (
          <g key={name} data-frame={name} className={name === highlighted ? 'tf-frame highlighted' : 'tf-frame'}>
            <line className="tf-axis-x" x1={x} y1={y} x2={x + cos} y2={y - sin} />
            <line className="tf-axis-y" x1={x} y1={y} x2={x - sin} y2={y - cos} />
            <circle cx={x} cy={y} r={2.5} />
            <text x={x + 5} y={y + 11 + labelLine(pose) * LABEL_LINE}>
              {name}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
