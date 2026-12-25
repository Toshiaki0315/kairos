import { useMemo, useState } from 'react';
import { ErrorBoundary } from './ErrorBoundary';
import { ContainerHeader } from './container/ContainerHeader';
import type { AppMode } from './container/ModeSwitch';
import { DropHint } from './emulator/DropHint';
import { EmulatorPane } from './emulator/EmulatorPane';
import { withLocalCommands } from './emulator/setupCommands';
import { MissionPanel } from './missions/MissionPanel';
import { devicesFromGraph, hasSafetyController, hasWorld, safetyControllerInputs } from './ros/devices';
import { ROSBRIDGE_URL } from './ros/graph';
import { RoslibRosClient } from './ros/RoslibRosClient';
import type { ServiceCall } from './ros/types';
import { useRosConnection } from './ros/useRosConnection';
import { useRosGraph } from './ros/useRosGraph';
import { VisualizerPane } from './visualizer/VisualizerPane';
import type { Tested } from './workbench/useTrials';

export function App() {
  const [client] = useState(() => new RoslibRosClient());
  const rosState = useRosConnection(client, ROSBRIDGE_URL);
  const { graph, refresh } = useRosGraph(client, rosState);
  const nodeNames = useMemo(() => graph?.nodes.map((n) => n.name) ?? null, [graph]);
  const devices = useMemo(() => (nodeNames ? devicesFromGraph(nodeNames) : null), [nodeNames]);
  const controllerInputs = useMemo(() => (graph ? safetyControllerInputs(graph) : []), [graph]);
  const [mode, setMode] = useState<AppMode>('sandbox');
  // Only the calls made, and the trials that ended, while the missions are shown count for them.
  const [serviceCalls, setServiceCalls] = useState<readonly ServiceCall[]>([]);
  const [tests, setTests] = useState<readonly Tested[]>([]);
  const changeMode = (next: AppMode) => {
    setMode(next);
    setServiceCalls([]);
    setTests([]);
  };
  // A mission opens its sample the file menu's way, so the setup bar reports it as it does a menu's.
  const [setupCommands] = useState(() => withLocalCommands(window.kairos?.setup));
  const openSample = setupCommands.api ? (id: string) => setupCommands.send({ type: 'sample', id }) : undefined;

  return (
    <div className="app">
      <ContainerHeader rosState={rosState} graph={graph} mode={mode} onModeChange={changeMode} />
      {mode === 'mission' && (
        <ErrorBoundary part="ミッション">
          <MissionPanel client={client} graph={graph} serviceCalls={serviceCalls} tests={tests} onOpenSample={openSample} />
        </ErrorBoundary>
      )}
      <main className="panes">
        <section className="pane">
          <h2>Emulator</h2>
          <ErrorBoundary part="Emulator">
            <EmulatorPane
              client={client}
              connectionState={rosState}
              devices={devices}
              controllerRunning={nodeNames ? hasSafetyController(nodeNames) : false}
              worldRunning={nodeNames ? hasWorld(nodeNames) : false}
              senders={graph?.senders}
              controllerInputs={controllerInputs}
              setupFiles={setupCommands.api}
              onDevicesChanged={() => void refresh()}
            />
          </ErrorBoundary>
        </section>
        <section className="pane visualizer-pane">
          <h2>Visualizer</h2>
          <ErrorBoundary part="Visualizer">
            <VisualizerPane
              client={client}
              graph={graph}
              connected={rosState === 'connected'}
              onRewired={() => void refresh()}
              onServiceCalled={(call) => setServiceCalls((calls) => [...calls, call])}
              onTested={(test) => setTests((before) => [...before, test])}
            />
          </ErrorBoundary>
        </section>
      </main>
      {setupCommands.api && <DropHint />}
    </div>
  );
}
