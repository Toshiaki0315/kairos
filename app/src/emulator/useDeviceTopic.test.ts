// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { FakeRosClient } from '../ros/testing/FakeRosClient';
import type { ParameterValue } from '../ros/types';
import { setDeviceTopic } from '../ros/wiring';
import { useDeviceTopic } from './useDeviceTopic';

const NODE = '/sensors/front';
const DEFAULT = '/sensors/front/distance';

/** A client whose parameter reads wait until the test answers them. */
function slowReads(client: FakeRosClient) {
  let answer: ((value: ParameterValue) => void) | undefined;
  client.getParameter.mockImplementation(
    () =>
      new Promise<ParameterValue | undefined>((resolve) => {
        answer = resolve;
      }),
  );
  return async (value: ParameterValue) => {
    await act(async () => {
      answer?.(value);
    });
  };
}

function setup(client: FakeRosClient) {
  // The cards get one onError for their whole life (EmulatorPane makes it with useCallback).
  const onError = vi.fn();
  return renderHook(() => useDeviceTopic(client, NODE, DEFAULT, true, onError));
}

describe('useDeviceTopic', () => {
  it('shows the topic the node has', async () => {
    const client = new FakeRosClient();
    const answer = slowReads(client);
    const { result } = setup(client);

    await answer('/somewhere');

    expect(result.current[0]).toBe('/somewhere');
  });

  it('keeps a topic set on the card while the node was still being asked for its own', async () => {
    const client = new FakeRosClient();
    const answer = slowReads(client);
    const { result } = setup(client);

    await act(async () => {
      expect(await result.current[1]('/robot/distance')).toBe(true);
    });
    // The answer is what the node had before the change.
    await answer('distance');

    expect(result.current[0]).toBe('/robot/distance');
  });

  it('keeps a topic wired elsewhere (a line drawn in the graph) while the node was still being asked', async () => {
    const client = new FakeRosClient();
    const answer = slowReads(client);
    const { result } = setup(client);

    await act(async () => {
      await setDeviceTopic(client, NODE, 'topic', '/robot/distance');
    });
    await answer('distance');

    expect(result.current[0]).toBe('/robot/distance');
  });

  it('still reads the topic again after reconnecting', async () => {
    const client = new FakeRosClient();
    const answer = slowReads(client);
    const onError = vi.fn();
    const { result, rerender } = renderHook(
      ({ connected }) => useDeviceTopic(client, NODE, DEFAULT, connected, onError),
      { initialProps: { connected: true } },
    );
    await act(async () => {
      await result.current[1]('/robot/distance');
    });
    await answer('distance');

    rerender({ connected: false });
    rerender({ connected: true });
    // Rewired elsewhere while the app was away: the new read is the truth.
    await answer('/elsewhere');

    expect(result.current[0]).toBe('/elsewhere');
  });
});
