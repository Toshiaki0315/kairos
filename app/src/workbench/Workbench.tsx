import { useState } from 'react';
import type { ConsoleApi, LaunchApi, NodeFileApi, NodeRunnerApi } from '../../electron/ipc';
import type { RosClient, ServiceCall } from '../ros/types';
import { Inspector } from '../visualizer/Inspector';
import type { HistorySample, TopicStats } from '../visualizer/TopicMonitor';
import { ActionPanel } from './ActionPanel';
import { ConsolePanel } from './ConsolePanel';
import { LaunchPanel } from './LaunchPanel';
import { NodeEditorPanel } from './NodeEditorPanel';
import { ParameterPanel } from './ParameterPanel';
import { ServiceCaller } from './ServiceCaller';
import { TfPanel } from './TfPanel';
import { TimelinePanel } from './TimelinePanel';
import { TopicInjector, type InjectorPreset } from './TopicInjector';
import { useNodeScripts } from './useNodeScripts';
import type { Tested } from './useTrials';
import { WorldPanel } from './WorldPanel';

type Tab =
  | 'inspector'
  | 'world'
  | 'injector'
  | 'service'
  | 'action'
  | 'tf'
  | 'timeline'
  | 'launch'
  | 'parameters'
  | 'console'
  | 'nodes';
const TABS: { id: Tab; label: string }[] = [
  { id: 'inspector', label: 'インスペクタ' },
  { id: 'world', label: '走行環境' },
  { id: 'injector', label: 'トピック送信' },
  { id: 'service', label: 'サービス呼び出し' },
  { id: 'action', label: 'アクション' },
  { id: 'tf', label: '座標系 (tf)' },
  { id: 'timeline', label: 'タイムライン' },
  { id: 'launch', label: 'launch' },
  { id: 'parameters', label: 'パラメータ' },
  { id: 'console', label: 'コンソール' },
  { id: 'nodes', label: 'ノード作成' },
];
/** The tabs that need more room than the others: code, the launch file and its log, and the map. */
const TALL: readonly Tab[] = ['nodes', 'launch', 'world'];

export interface WorkbenchProps {
  client: RosClient;
  connected: boolean;
  topics: readonly { name: string; type: string }[];
  services: readonly { name: string; type: string }[];
  parameterNodes: readonly string[];
  actions: readonly { name: string; type: string }[];
  /** Every node in the graph, the infrastructure included; null while the graph is not known. */
  nodeNames: readonly string[] | null;
  selectedTopic: { name: string; type: string } | null;
  stats: TopicStats | null;
  /** The clock of the topics' history, in milliseconds. */
  now?: number;
  /** The recent messages of a topic, for the inspector's value chart. */
  historyOf?: (topic: string) => HistorySample[];
  /** Told of each service call that was answered in the service tab. */
  onServiceCalled?: (call: ServiceCall) => void;
  /** Told of each trial and sweep in the driving world when it has ended. */
  onTested?: (test: Tested) => void;
  /** Called after the driving world was started or ended, so the graph can be re-read right away. */
  onDevicesChanged?: () => void;
  /** Runs commands in the ROS 2 container; defaults to the one the KaiRos app provides. */
  consoleApi?: ConsoleApi;
  /** Runs a Python node written in the app; defaults to the one the KaiRos app provides. */
  nodeRunnerApi?: NodeRunnerApi;
  /** Saves and reads Python files; defaults to the one the KaiRos app provides. */
  nodeFiles?: NodeFileApi;
  /** Reads what ros2 launch runs and says; defaults to the one the KaiRos app provides. */
  launchApi?: LaunchApi;
}

/** Tabs under the graph: the inspector, the driving world, the topic injector, service calls, actions, coordinate frames, a node timeline, what ros2 launch runs, parameters, a console and a node editor. */
export function Workbench({
  client,
  connected,
  topics,
  services,
  parameterNodes,
  actions,
  nodeNames,
  selectedTopic,
  stats,
  now,
  historyOf,
  onServiceCalled,
  onTested,
  onDevicesChanged,
  consoleApi = window.kairos?.console,
  nodeRunnerApi = window.kairos?.nodes,
  nodeFiles = window.kairos?.nodeFiles,
  launchApi = window.kairos?.launch,
}: WorkbenchProps) {
  const [tab, setTab] = useState<Tab>('inspector');
  const [preset, setPreset] = useState<InjectorPreset | null>(null);
  const ownNodes = useNodeScripts(nodeRunnerApi);

  const sendTo = (topic: { name: string; type: string }) => {
    setPreset((prev) => ({ topic: topic.name, type: topic.type, seq: (prev?.seq ?? 0) + 1 }));
    setTab('injector');
  };

  // The graph above gives some of its room to the tall tabs.
  return (
    <section className={`workbench${TALL.includes(tab) ? ' tall' : ''}`} aria-label="ワークベンチ">
      <div className="tabs" role="tablist">
        {TABS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`workbench-tab-${id}`}
            aria-selected={tab === id}
            aria-controls={`workbench-panel-${id}`}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>
      {/* Every panel stays mounted so a running stream or a typed request survives switching tabs. */}
      <div role="tabpanel" id="workbench-panel-inspector" aria-labelledby="workbench-tab-inspector" hidden={tab !== 'inspector'}>
        <Inspector topic={selectedTopic} stats={stats} now={now} historyOf={historyOf} onSendTo={sendTo} />
      </div>
      <div role="tabpanel" id="workbench-panel-world" aria-labelledby="workbench-tab-world" hidden={tab !== 'world'}>
        <WorldPanel client={client} connected={connected} active={tab === 'world'} nodes={nodeNames} onDevicesChanged={onDevicesChanged} ownNodes={ownNodes} onTested={onTested} />
      </div>
      <div role="tabpanel" id="workbench-panel-injector" aria-labelledby="workbench-tab-injector" hidden={tab !== 'injector'}>
        <TopicInjector client={client} connected={connected} topics={topics} preset={preset} />
      </div>
      <div role="tabpanel" id="workbench-panel-service" aria-labelledby="workbench-tab-service" hidden={tab !== 'service'}>
        <ServiceCaller client={client} connected={connected} services={services} onCalled={onServiceCalled} />
      </div>
      <div role="tabpanel" id="workbench-panel-action" aria-labelledby="workbench-tab-action" hidden={tab !== 'action'}>
        <ActionPanel client={client} connected={connected} actions={actions} />
      </div>
      <div role="tabpanel" id="workbench-panel-tf" aria-labelledby="workbench-tab-tf" hidden={tab !== 'tf'}>
        <TfPanel client={client} connected={connected} />
      </div>
      <div role="tabpanel" id="workbench-panel-timeline" aria-labelledby="workbench-tab-timeline" hidden={tab !== 'timeline'}>
        <TimelinePanel nodes={nodeNames} />
      </div>
      <div role="tabpanel" id="workbench-panel-launch" aria-labelledby="workbench-tab-launch" hidden={tab !== 'launch'}>
        <LaunchPanel api={launchApi} connected={connected} />
      </div>
      <div
        role="tabpanel"
        id="workbench-panel-parameters"
        aria-labelledby="workbench-tab-parameters"
        hidden={tab !== 'parameters'}
      >
        <ParameterPanel client={client} connected={connected} nodes={parameterNodes} />
      </div>
      <div role="tabpanel" id="workbench-panel-console" aria-labelledby="workbench-tab-console" hidden={tab !== 'console'}>
        <ConsolePanel api={consoleApi} connected={connected} />
      </div>
      <div role="tabpanel" id="workbench-panel-nodes" aria-labelledby="workbench-tab-nodes" hidden={tab !== 'nodes'}>
        <NodeEditorPanel nodes={ownNodes} connected={connected} files={nodeFiles} />
      </div>
    </section>
  );
}
