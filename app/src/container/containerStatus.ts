import type { ContainerState } from '../../electron/container/types';

export interface ContainerStatusView {
  label: string;
  canStart: boolean;
  canStop: boolean;
  busy: boolean;
}

const LABELS: Record<ContainerState, string> = {
  idle: '停止中',
  checking: '環境を確認中…',
  starting_colima: 'Colima を起動中…',
  starting_ros2: 'ROS 2 を起動中…',
  running: 'ROS 2 稼働中',
  stopping: '停止処理中…',
  error: 'エラー',
};

const BUSY_STATES: ReadonlySet<ContainerState> = new Set([
  'checking',
  'starting_colima',
  'starting_ros2',
  'stopping',
]);

export function describeContainerState(state: ContainerState): ContainerStatusView {
  return {
    label: LABELS[state],
    canStart: state === 'idle' || state === 'error',
    canStop: state === 'running' || state === 'error',
    busy: BUSY_STATES.has(state),
  };
}
