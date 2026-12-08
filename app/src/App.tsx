import { useState } from 'react';
import { ContainerHeader } from './container/ContainerHeader';
import { EmulatorPane } from './emulator/EmulatorPane';
import { ROSBRIDGE_URL } from './ros/graph';
import { RoslibRosClient } from './ros/RoslibRosClient';
import { useRosConnection } from './ros/useRosConnection';
import { VisualizerPane } from './visualizer/VisualizerPane';

export function App() {
  const [client] = useState(() => new RoslibRosClient());
  const rosState = useRosConnection(client, ROSBRIDGE_URL);

  return (
    <div className="app">
      <ContainerHeader rosState={rosState} />
      <main className="panes">
        <section className="pane">
          <h2>Emulator</h2>
          <EmulatorPane client={client} connectionState={rosState} />
        </section>
        <section className="pane visualizer-pane">
          <h2>Visualizer</h2>
          <VisualizerPane client={client} />
        </section>
      </main>
    </div>
  );
}
