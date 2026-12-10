import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import type { NodeKind } from '../ros/rosGraph';
import type { RosNodeData, TopicNodeData } from './graphModel';

const KIND_LABELS: Record<NodeKind, string> = {
  device: 'Node',
  controller: 'Node',
  gui: 'GUI 手動送信',
  external: '外部',
};

const KIND_TITLES: Partial<Record<NodeKind, string>> = {
  gui: 'トピック送信ツールから送ったメッセージは、rosbridge がこのノードとして Publish します',
  external: 'KaiRos が起動していないノードです（ros2 run で起動したノードやマイコンなど）',
};

export function RosNodeCard({ data }: NodeProps<Node<RosNodeData, 'rosNode'>>) {
  return (
    <div className={`graph-node ros-node kind-${data.kind}`} title={KIND_TITLES[data.kind]}>
      <Handle type="target" position={Position.Left} isConnectable={data.canReceive} />
      <span className="graph-node-kind">{KIND_LABELS[data.kind]}</span>
      <span className="graph-node-label">{data.label}</span>
      <Handle type="source" position={Position.Right} isConnectable={data.canSend} />
    </div>
  );
}

export function TopicNodeCard({ data }: NodeProps<Node<TopicNodeData, 'topic'>>) {
  return (
    <div className="graph-node topic-node">
      <Handle type="target" position={Position.Left} isConnectable={false} />
      <span className="graph-node-kind">Topic</span>
      <span className="graph-node-label">{data.label}</span>
      <span className="graph-node-type">{data.messageType}</span>
      {data.publishers > 1 && (
        <span
          className="graph-node-warning"
          title="同じトピックに Publisher が複数あると、受け取る側には両方の指令が混ざって届きます"
        >
          ⚠ Publisher ×{data.publishers}
        </span>
      )}
      {/* A line can start from any topic; it ends on a device (see connection.ts). */}
      <Handle type="source" position={Position.Right} />
    </div>
  );
}
