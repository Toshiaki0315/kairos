import { useLayoutEffect, useRef } from 'react';
import { BaseEdge, getBezierPath, type Edge, type EdgeProps } from '@xyflow/react';
import type { Packet } from './packets';

export const PACKET_TRAVEL_MS = 800;

export type PacketEdgeRenderData = { topic: string; packets: Packet[]; highlighted: boolean };

/** Edge that animates a dot from source to target for every received message. */
export function PacketEdge(props: EdgeProps<Edge<PacketEdgeRenderData, 'packet'>>) {
  const { id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, markerEnd, data } = props;
  const [path] = getBezierPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition });
  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        markerEnd={markerEnd}
        interactionWidth={24}
        className={data?.highlighted ? 'packet-edge highlighted' : 'packet-edge'}
      />
      {data?.packets.map((packet) => <PacketDot key={packet.id} path={path} />)}
    </>
  );
}

function PacketDot({ path }: { path: string }) {
  const motionRef = useRef<SVGAnimateMotionElement>(null);
  // Elements added after the SVG timeline started must be started explicitly.
  useLayoutEffect(() => {
    motionRef.current?.beginElement?.();
  }, []);
  return (
    <circle r={5} className="packet">
      <animateMotion ref={motionRef} dur={`${PACKET_TRAVEL_MS}ms`} begin="indefinite" fill="freeze" path={path} />
    </circle>
  );
}
