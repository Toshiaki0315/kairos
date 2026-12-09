import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { FakeRosClient } from './testing/FakeRosClient';
import { useRosGraph } from './useRosGraph';
import type { RosConnectionState } from './types';

// @vitest-environment jsdom

function graphClient() {
  const client = new FakeRosClient();
  let nodes = ['/sensors/front'];
  client.services.set('/graph_inspector/get_graph', () => ({
    nodes: nodes.map((name) => ({ name, publishing: [], subscribing: [] })),
    topics: [],
  }));
  return { client, setNodes: (next: string[]) => (nodes = next) };
}

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe('useRosGraph', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('stays empty and does not call ROS while disconnected', async () => {
    const { client } = graphClient();
    const { result } = renderHook(() => useRosGraph(client, 'disconnected', 1000));
    await flush();

    expect(result.current.graph).toBeNull();
    expect(client.callService).not.toHaveBeenCalled();
  });

  it('fetches on connect and then polls', async () => {
    const { client, setNodes } = graphClient();
    const { result } = renderHook(() => useRosGraph(client, 'connected', 1000));
    await flush();
    expect(result.current.graph?.nodes.map((n) => n.name)).toEqual(['/sensors/front']);

    setNodes(['/sensors/front', '/sensors/rear']);
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    await flush();

    expect(result.current.graph?.nodes.map((n) => n.name)).toEqual(['/sensors/front', '/sensors/rear']);
  });

  it('keeps the same graph object while nothing changes', async () => {
    const { client } = graphClient();
    const { result } = renderHook(() => useRosGraph(client, 'connected', 1000));
    await flush();
    const first = result.current.graph;

    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    await flush();

    expect(result.current.graph).toBe(first);
  });

  it('refresh() fetches immediately', async () => {
    const { client, setNodes } = graphClient();
    const { result } = renderHook(() => useRosGraph(client, 'connected', 60_000));
    await flush();

    setNodes(['/motors/left']);
    await act(async () => {
      await result.current.refresh();
    });

    expect(result.current.graph?.nodes.map((n) => n.name)).toEqual(['/motors/left']);
  });

  it('clears the graph when the connection drops', async () => {
    const { client } = graphClient();
    let state: RosConnectionState = 'connected';
    const { result, rerender } = renderHook(() => useRosGraph(client, state, 1000));
    await flush();
    expect(result.current.graph).not.toBeNull();

    state = 'disconnected';
    rerender();

    expect(result.current.graph).toBeNull();
  });
});
