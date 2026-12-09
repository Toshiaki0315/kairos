import { useMemo, useState } from 'react';
import { ContainerHeader } from './container/ContainerHeader';
import { EmulatorPane } from './emulator/EmulatorPane';
import { devicesFromGraph } from './ros/devices';
import { ROSBRIDGE_URL } from './ros/graph';
import { RoslibRosClient } from './ros/RoslibRosClient';
import { useRosConnection } from './ros/useRosConnection';
import { useRosGraph } from './ros/useRosGraph';
import { VisualizerPane } from './visualizer/VisualizerPane';

export function App() {
  const [client] = useState(() => new RoslibRosClient());
  const rosState = useRosConnection(client, ROSBRIDGE_URL);
  const { graph, refresh } = useRosGraph(client, rosState);
  const devices = useMemo(() => (graph ? devicesFromGraph(graph.nodes.map((n) => n.name)) : null), [graph]);

  return (
    <div className="app">
      <ContainerHeader rosState={rosState} />
      <main className="panes">
        <section className="pane">
          <h2>Emulator</h2>
          <EmulatorPane
            client={client}
            connectionState={rosState}
            devices={devices}
            onDevicesChanged={() => void refresh()}
          />
        </section>
        <section className="pane visualizer-pane">
          <h2>Visualizer</h2>
          <VisualizerPane client={client} graph={graph} />
        </section>
      </main>
    </div>
  );
}
