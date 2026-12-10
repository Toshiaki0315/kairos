import { hasCompetingPublishers, type RosGraph } from '../ros/rosGraph';

/** Header counters: how big the ROS graph is, and whether any topic has competing publishers. */
export function GraphSummary({ graph }: { graph: RosGraph | null }) {
  if (!graph) return null;
  const crowded = graph.topics.filter(hasCompetingPublishers).length;
  return (
    <dl className="graph-summary">
      <dt>ノード</dt>
      <dd>{graph.nodes.length}</dd>
      <dt>トピック</dt>
      <dd>{graph.topics.length}</dd>
      {crowded > 0 && <dd className="warning">⚠ Publisher 重複 {crowded}</dd>}
    </dl>
  );
}
