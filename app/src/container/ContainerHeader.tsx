import { useEffect, useState } from 'react';
import type { ContainerState } from '../../electron/container/types';
import type { IpcResult } from '../../electron/ipc';
import { describeContainerState } from './containerStatus';
import type { RosConnectionState } from '../ros/types';
import { describeRosConnection } from '../ros/rosStatus';
import type { RosGraph } from '../ros/rosGraph';
import { GraphSummary } from './GraphSummary';

export function ContainerHeader({ rosState, graph }: { rosState: RosConnectionState; graph: RosGraph | null }) {
  const [state, setState] = useState<ContainerState>('idle');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const { container } = window.kairos;
    void container.getState().then(setState);
    return container.onStateChange(setState);
  }, []);

  const view = describeContainerState(state);

  const run = async (action: () => Promise<IpcResult>) => {
    setError(null);
    const result = await action();
    if (!result.ok) setError(result.error);
  };

  return (
    <header className="header">
      <h1>KaiRos</h1>
      <span className="mode">Sandbox / 自由実験モード</span>
      <span className={`status status-${state}`} aria-live="polite">
        {view.label}
      </span>
      <span className={`status ros-${rosState}`} aria-live="polite">
        {describeRosConnection(rosState)}
      </span>
      <button className="start" disabled={!view.canStart} onClick={() => run(window.kairos.container.start)}>
        ▶ 起動
      </button>
      <button disabled={!view.canStop} onClick={() => run(window.kairos.container.stop)}>
        ■ 停止
      </button>
      {error && <span className="error-message">{error}</span>}
      <span className="spacer" />
      <GraphSummary graph={graph} />
    </header>
  );
}
