import { describe, it, expect } from 'vitest';
import { describeContainerState } from './containerStatus';
import type { ContainerState } from '../../electron/container/types';

describe('describeContainerState', () => {
  it('allows start only when idle or after an error', () => {
    expect(describeContainerState('idle')).toMatchObject({ canStart: true, canStop: false });
    expect(describeContainerState('error').canStart).toBe(true);
  });

  it('allows stop only when running or after an error', () => {
    expect(describeContainerState('running')).toMatchObject({ canStart: false, canStop: true });
    expect(describeContainerState('error').canStop).toBe(true);
  });

  it('disables both controls and marks busy while a transition is in progress', () => {
    const busy: ContainerState[] = ['checking', 'starting_colima', 'starting_ros2', 'stopping'];
    for (const state of busy) {
      expect(describeContainerState(state)).toMatchObject({ canStart: false, canStop: false, busy: true });
    }
  });

  it('gives each state a distinct Japanese label', () => {
    const states: ContainerState[] = [
      'idle', 'checking', 'starting_colima', 'starting_ros2', 'running', 'stopping', 'error',
    ];
    const labels = states.map((s) => describeContainerState(s).label);
    expect(new Set(labels).size).toBe(states.length);
    expect(describeContainerState('running').label).toBe('ROS 2 稼働中');
  });
});
