import { useEffect, useMemo, useRef, useState } from 'react';
import { Background, ReactFlow, useNodesState, type EdgeTypes, type NodeTypes } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { RosTopics } from '../ros/graph';
import type { RosClient } from '../ros/types';
import { RosNodeCard, TopicNodeCard } from './GraphNodes';
import { Inspector } from './Inspector';
import { PACKET_TRAVEL_MS, PacketEdge } from './PacketEdge';
import { buildGraph, edgeIdsForTopic, type RosGraphNode } from './graphModel';
import { addPacket, prunePackets, type Packet } from './packets';
import { TopicMonitor } from './TopicMonitor';

const nodeTypes: NodeTypes = { rosNode: RosNodeCard, topic: TopicNodeCard };
const edgeTypes: EdgeTypes = { packet: PacketEdge };
const TOPICS = [RosTopics.distance, RosTopics.cmdVel];
const MAX_PACKETS_PER_EDGE = 10;
const REFRESH_MS = 250;

export function VisualizerPane({ client }: { client: RosClient }) {
  const graph = useMemo(buildGraph, []);
  const monitor = useMemo(() => new TopicMonitor(), []);
  const nextPacketId = useRef(0);
  const [packets, setPackets] = useState<Record<string, Packet[]>>({});
  const [selectedTopic, setSelectedTopic] = useState<string | null>(null);
  const [now, setNow] = useState(() => performance.now());
  // React Flow writes measured sizes back through onNodesChange; recreating node
  // objects on every render would discard them and hide the node and its edges.
  const [nodes, setNodes, onNodesChange] = useNodesState<RosGraphNode>(graph.nodes);

  useEffect(() => {
    setNodes((prev) =>
      prev.map((node) => {
        const className = node.type === 'topic' && node.data.label === selectedTopic ? 'selected-topic' : undefined;
        return node.className === className ? node : { ...node, className };
      }),
    );
  }, [selectedTopic, setNodes]);

  useEffect(() => {
    const unsubscribes = TOPICS.map((topic) =>
      client.subscribe(topic.name, topic.type, (message) => {
        const receivedAt = performance.now();
        monitor.record(topic.name, message, receivedAt);
        setNow(receivedAt);
        setPackets((prev) => {
          const next = { ...prev };
          for (const edgeId of edgeIdsForTopic(graph.edges, topic.name)) {
            const packet = { id: nextPacketId.current++, createdAt: receivedAt };
            next[edgeId] = addPacket(prev[edgeId] ?? [], packet, {
              ttlMs: PACKET_TRAVEL_MS,
              max: MAX_PACKETS_PER_EDGE,
            });
          }
          return next;
        });
      }),
    );
    return () => unsubscribes.forEach((unsubscribe) => unsubscribe());
  }, [client, graph, monitor]);

  // Refresh the rate display and clear finished packets when messages stop.
  useEffect(() => {
    const timer = setInterval(() => {
      const current = performance.now();
      setNow(current);
      setPackets((prev) => {
        let changed = false;
        const next: Record<string, Packet[]> = {};
        for (const [edgeId, list] of Object.entries(prev)) {
          next[edgeId] = prunePackets(list, current, PACKET_TRAVEL_MS);
          changed ||= next[edgeId] !== list;
        }
        return changed ? next : prev;
      });
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, []);

  const edges = graph.edges.map((edge) => ({
    ...edge,
    data: {
      topic: edge.data!.topic,
      packets: packets[edge.id] ?? [],
      highlighted: edge.data!.topic === selectedTopic,
    },
  }));

  const selected = TOPICS.find((topic) => topic.name === selectedTopic) ?? null;

  return (
    <div className="visualizer">
      <div className="graph">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          onNodesChange={onNodesChange}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          fitView
          nodesDraggable={false}
          nodesConnectable={false}
          elementsSelectable={false}
          onNodeClick={(_, node) => {
            if (node.type === 'topic') setSelectedTopic(node.data.label);
          }}
          onEdgeClick={(_, edge) => setSelectedTopic(edge.data?.topic ?? null)}
          onPaneClick={() => setSelectedTopic(null)}
        >
          <Background />
        </ReactFlow>
      </div>
      <Inspector topic={selected} stats={selected ? monitor.getStats(selected.name, now) : null} />
    </div>
  );
}
