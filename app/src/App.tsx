import { useMemo, useState } from 'react';
import { ContainerHeader } from './container/ContainerHeader';
import type { AppMode } from './container/ModeSwitch';
import { DropHint } from './emulator/DropHint';
import { EmulatorPane } from './emulator/EmulatorPane';
import { withLocalCommands } from './emulator/setupCommands';
import { MissionPanel } from './missions/MissionPanel';
import { devicesFromGraph, hasSafetyController, safetyControllerInputs, safetyControllerOutputs } from './ros/devices';
import { ROSBRIDGE_URL } from './ros/graph';
import { RoslibRosClient } from './ros/RoslibRosClient';
import { useRosConnection } from './ros/useRosConnection';
import { useRosGraph } from './ros/useRosGraph';
import { VisualizerPane } from './visualizer/VisualizerPane';

export function App() {
  const [client] = useState(() => new RoslibRosClient());
  const rosState = useRosConnection(client, ROSBRIDGE_URL);
  const { graph, refresh } = useRosGraph(client, rosState);
  const nodeNames = useMemo(() => graph?.nodes.map((n) => n.name) ?? null, [graph]);
  const devices = useMemo(() => (nodeNames ? devicesFromGraph(nodeNames) : null), [nodeNames]);
  const controllerOutputs = useMemo(() => (graph ? safetyControllerOutputs(graph.nodes) : []), [graph]);
  const controllerInputs = useMemo(() => (graph ? safetyControllerInputs(graph) : []), [graph]);
  const [mode, setMode] = useState<AppMode>('sandbox');
  // A mission opens its sample the file menu's way, so the setup bar reports it as it does a menu's.
  const [setupCommands] = useState(() => withLocalCommands(window.kairos?.setup));
  const openSample = setupCommands.api ? (id: string) => setupCommands.send({ type: 'sample', id }) : undefined;

  return (
    <div className="app">
      <ContainerHeader rosState={rosState} graph={graph} mode={mode} onModeChange={setMode} />
      {mode === 'mission' && <MissionPanel client={client} graph={graph} onOpenSample={openSample} />}
      <main className="panes">
        <section className="pane">
          <h2>Emulator</h2>
          <EmulatorPane
            client={client}
            connectionState={rosState}
            devices={devices}
            controllerRunning={nodeNames ? hasSafetyController(nodeNames) : false}
            controllerOutputs={controllerOutputs}
            controllerInputs={controllerInputs}
            setupFiles={setupCommands.api}
            onDevicesChanged={() => void refresh()}
          />
        </section>
        <section className="pane visualizer-pane">
          <h2>Visualizer</h2>
          <VisualizerPane
            client={client}
            graph={graph}
            connected={rosState === 'connected'}
            onRewired={() => void refresh()}
          />
        </section>
      </main>
      {setupCommands.api && <DropHint />}
    </div>
  );
}
