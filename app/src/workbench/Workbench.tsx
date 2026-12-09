import { useState } from 'react';
import type { RosClient } from '../ros/types';
import { Inspector } from '../visualizer/Inspector';
import type { TopicStats } from '../visualizer/TopicMonitor';
import { TopicInjector, type InjectorPreset } from './TopicInjector';

type Tab = 'inspector' | 'injector';
const TABS: { id: Tab; label: string }[] = [
  { id: 'inspector', label: 'インスペクタ' },
  { id: 'injector', label: 'トピック送信' },
];

export interface WorkbenchProps {
  client: RosClient;
  connected: boolean;
  topics: readonly { name: string; type: string }[];
  selectedTopic: { name: string; type: string } | null;
  stats: TopicStats | null;
}

/** Tabs under the graph: the inspector for the selected topic and the topic injector. */
export function Workbench({ client, connected, topics, selectedTopic, stats }: WorkbenchProps) {
  const [tab, setTab] = useState<Tab>('inspector');
  const [preset, setPreset] = useState<InjectorPreset | null>(null);

  const sendTo = (topic: { name: string; type: string }) => {
    setPreset((prev) => ({ topic: topic.name, type: topic.type, seq: (prev?.seq ?? 0) + 1 }));
    setTab('injector');
  };

  return (
    <section className="workbench" aria-label="ワークベンチ">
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
      {/* Both panels stay mounted so a running stream survives switching tabs. */}
      <div role="tabpanel" id="workbench-panel-inspector" aria-labelledby="workbench-tab-inspector" hidden={tab !== 'inspector'}>
        <Inspector topic={selectedTopic} stats={stats} onSendTo={sendTo} />
      </div>
      <div role="tabpanel" id="workbench-panel-injector" aria-labelledby="workbench-tab-injector" hidden={tab !== 'injector'}>
        <TopicInjector client={client} connected={connected} topics={topics} preset={preset} />
      </div>
    </section>
  );
}
