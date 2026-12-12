import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Background,
  ReactFlow,
  useNodesState,
  useReactFlow,
  useStore,
  type EdgeTypes,
  type NodeTypes,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import type { RosGraph } from '../ros/rosGraph';
import type { RosClient, ServiceCall } from '../ros/types';
import { applyConnection } from './connection';
import { RosNodeCard, TopicNodeCard } from './GraphNodes';
import { PACKET_TRAVEL_MS, PacketEdge } from './PacketEdge';
import { buildGraph, edgeIdsForTopic, type FlowEdge, type FlowNode } from './graphModel';
import { FIT_VIEW_OPTIONS, GRAPH_ARIA_LABELS, GraphZoomControls, MIN_ZOOM } from './GraphZoomControls';
import { addPacket, prunePackets, type Packet } from './packets';
import { TopicMonitor } from './TopicMonitor';
import { useRefitOnResize } from './useRefitOnResize';
import type { Tested } from '../workbench/useTrials';
import { Workbench } from '../workbench/Workbench';

const nodeTypes: NodeTypes = { rosNode: RosNodeCard, topic: TopicNodeCard };
const edgeTypes: EdgeTypes = { packet: PacketEdge };
const MAX_PACKETS_PER_EDGE = 10;
const REFRESH_MS = 250;
const EMPTY_MODEL: { nodes: FlowNode[]; edges: FlowEdge[] } = { nodes: [], edges: [] };

/** Keeps the whole graph in view when its pane is resized (window size, mission panel). */
function RefitOnResize() {
  const { fitView } = useReactFlow();
  const width = useStore((state) => state.width);
  const height = useStore((state) => state.height);
  useRefitOnResize(width, height, () => void fitView(FIT_VIEW_OPTIONS));
  return null;
}

export interface VisualizerPaneProps {
  client: RosClient;
  /** The current ROS graph, or null while ROS 2 is not reachable. */
  graph: RosGraph | null;
  /** Whether rosbridge is connected; the topic injector only sends while it is. */
  connected?: boolean;
  /** Called after something here changed the devices or their wiring, so the graph can be re-read right away. */
  onRewired?: () => void;
  /** Told of each service call that was answered in the workbench. */
  onServiceCalled?: (call: ServiceCall) => void;
  /** Told of each trial and sweep in the driving world when it has ended. */
  onTested?: (test: Tested) => void;
}

export function VisualizerPane({
  client,
  graph,
  connected = graph !== null,
  onRewired,
  onServiceCalled,
  onTested,
}: VisualizerPaneProps) {
  const model = useMemo(() => (graph ? buildGraph(graph) : EMPTY_MODEL), [graph]);
  const modelRef = useRef(model);
  useLayoutEffect(() => {
    modelRef.current = model;
  }, [model]);
  const monitor = useMemo(() => new TopicMonitor(), []);
  const nextPacketId = useRef(0);
  const [packets, setPackets] = useState<Record<string, Packet[]>>({});
  const [selectedTopic, setSelectedTopic] = useState<string | null>(null);
  const [now, setNow] = useState(() => performance.now());
  // React Flow writes measured sizes back through onNodesChange; recreating node
  // objects on every render would discard them and hide the node and its edges.
  const [nodes, setNodes, onNodesChange] = useNodesState<FlowNode>(model.nodes);

  useEffect(() => {
    setNodes(model.nodes);
  }, [model, setNodes]);

  useEffect(() => {
    setNodes((prev) =>
      prev.map((node) => {
        const className = node.type === 'topic' && node.data.label === selectedTopic ? 'selected-topic' : undefined;
        return node.className === className ? node : { ...node, className };
      }),
    );
  }, [model, selectedTopic, setNodes]);

  // Subscribe to the topics in the graph, adding and dropping subscriptions as devices come and go.
  const subscriptions = useRef(new Map<string, () => void>());
  // A key rather than graph.topics, so a re-fetched but unchanged graph does not resubscribe.
  // Topic and type names never contain "|" or ",".
  const topicsKey = graph?.topics.map((t) => `${t.name}|${t.type}`).join(',') ?? '';
  useEffect(() => {
    const wanted = new Map(
      topicsKey === '' ? [] : topicsKey.split(',').map((entry) => entry.split('|') as [string, string]),
    );
    for (const [topic, unsubscribe] of subscriptions.current) {
      if (!wanted.has(topic)) {
        unsubscribe();
        subscriptions.current.delete(topic);
      }
    }
    for (const [topic, type] of wanted) {
      if (subscriptions.current.has(topic)) continue;
      const unsubscribe = client.subscribe(topic, type, (message) => {
        const receivedAt = performance.now();
        monitor.record(topic, message, receivedAt);
        setNow(receivedAt);
        setPackets((prev) => {
          const next = { ...prev };
          for (const edgeId of edgeIdsForTopic(modelRef.current.edges, topic)) {
            const packet = { id: nextPacketId.current++, createdAt: receivedAt };
            next[edgeId] = addPacket(prev[edgeId] ?? [], packet, {
              ttlMs: PACKET_TRAVEL_MS,
              max: MAX_PACKETS_PER_EDGE,
            });
          }
          return next;
        });
      });
      subscriptions.current.set(topic, unsubscribe);
    }
  }, [client, monitor, topicsKey]);

  useEffect(() => {
    const current = subscriptions.current;
    return () => {
      for (const unsubscribe of current.values()) unsubscribe();
      current.clear();
    };
  }, [client]);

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

  const edges = model.edges.map((edge) => ({
    ...edge,
    data: {
      topic: edge.data!.topic,
      packets: packets[edge.id] ?? [],
      highlighted: edge.data!.topic === selectedTopic,
    },
  }));

  // What the last line drawn in the graph did, or why it could not be drawn.
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const drawLine = async (sourceId: string, targetId: string) => {
    if (!graph) return;
    const problem = await applyConnection(client, graph, sourceId, targetId);
    if (problem === null) {
      const name = (id: string) => id.slice(id.indexOf(':') + 1);
      setNotice({ ok: true, text: `つなぎました: ${name(sourceId)} → ${name(targetId)}` });
      onRewired?.();
    } else {
      setNotice({ ok: false, text: problem });
    }
  };

  const selected = graph?.topics.find((topic) => topic.name === selectedTopic) ?? null;
  // Remounting React Flow when the shape of the graph changes re-runs fitView for the new layout.
  const layoutKey = model.nodes.map((n) => n.id).join(',');

  return (
    <div className="visualizer">
      <div className="graph">
        {graph ? (
          <ReactFlow
            key={layoutKey}
            nodes={nodes}
            edges={edges}
            onNodesChange={onNodesChange}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            colorMode="dark"
            fitView
            fitViewOptions={FIT_VIEW_OPTIONS}
            minZoom={MIN_ZOOM}
            ariaLabelConfig={GRAPH_ARIA_LABELS}
            nodesDraggable={false}
            nodesConnectable={connected}
            onConnect={({ source, target }) => void drawLine(source, target)}
            elementsSelectable={false}
            onNodeClick={(_, node) => {
              if (node.type === 'topic') setSelectedTopic(node.data.label);
            }}
            onEdgeClick={(_, edge) => setSelectedTopic(edge.data?.topic ?? null)}
            onPaneClick={() => {
              setSelectedTopic(null);
              setNotice(null);
            }}
          >
            <Background color="#2d3748" gap={20} />
            <RefitOnResize />
            <GraphZoomControls />
          </ReactFlow>
        ) : (
          <p className="graph-empty">ROS 2 に接続すると、ノードとトピックのグラフを表示します。</p>
        )}
        {graph && notice && (
          <p role={notice.ok ? 'status' : 'alert'} className={`graph-notice${notice.ok ? '' : ' error'}`}>
            {notice.text}
          </p>
        )}
      </div>
      <Workbench
        client={client}
        connected={connected}
        topics={graph?.topics ?? []}
        services={graph?.services ?? []}
        parameterNodes={graph?.parameterNodes ?? []}
        actions={graph?.actions ?? []}
        nodeNames={graph?.allNodes ?? null}
        selectedTopic={selected}
        stats={selected ? monitor.getStats(selected.name, now) : null}
        now={now}
        historyOf={(topic) => monitor.getHistory(topic, now)}
        onServiceCalled={onServiceCalled}
        onTested={onTested}
        onDevicesChanged={onRewired}
      />
    </div>
  );
}
