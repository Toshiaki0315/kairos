import { act } from '@testing-library/react';
import { vi } from 'vitest';
import type { ConsoleOutcome, NodeRunnerApi } from '../../../electron/ipc';

/** A runner whose nodes run until the test ends them. */
export function fakeNodeRunner() {
  const listeners = new Set<(name: string, chunk: string) => void>();
  const pending = new Map<string, (outcome: ConsoleOutcome) => void>();
  const api: NodeRunnerApi = {
    run: vi.fn((name: string, _code: string) => new Promise<ConsoleOutcome>((resolve) => pending.set(name, resolve))),
    stop: vi.fn(async (_name: string) => {}),
    onOutput: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
  return {
    api,
    emit: (name: string, chunk: string) => act(() => listeners.forEach((listener) => listener(name, chunk))),
    finish: (name: string, outcome: ConsoleOutcome = { ok: true, exitCode: 0 }) =>
      act(async () => {
        pending.get(name)?.(outcome);
        pending.delete(name);
      }),
  };
}
