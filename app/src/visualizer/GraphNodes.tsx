import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import type { RosNodeData, TopicNodeData } from './graphModel';

export function RosNodeCard({ data }: NodeProps<Node<RosNodeData, 'rosNode'>>) {
  return (
    <div className="graph-node ros-node">
      <Handle type="target" position={Position.Left} isConnectable={false} />
      <span className="graph-node-kind">Node</span>
      <span className="graph-node-label">{data.label}</span>
      <Handle type="source" position={Position.Right} isConnectable={false} />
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
      <Handle type="source" position={Position.Right} isConnectable={false} />
    </div>
  );
}
