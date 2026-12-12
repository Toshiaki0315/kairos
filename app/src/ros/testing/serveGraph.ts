import type { FakeRosClient } from './FakeRosClient';

/** Makes /graph_inspector answer with these nodes, each with the topics it publishes on. */
export function serveGraph(client: FakeRosClient, nodes: Record<string, string[]>): void {
  client.services.set('/graph_inspector/get_graph', () => ({
    nodes: Object.entries(nodes).map(([name, publishing]) => ({ name, publishing, subscribing: [] })),
    topics: [],
  }));
}
