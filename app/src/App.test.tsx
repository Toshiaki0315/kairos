// @vitest-environment jsdom
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';

const { broken, pane } = vi.hoisted(() => {
  const broken = { pane: '' };
  const pane = (name: string) => () => {
    if (broken.pane === name) throw new Error(`${name} broke`);
    return `${name} drawn`;
  };
  return { broken, pane };
});
vi.mock('./ros/RoslibRosClient', async () => ({
  RoslibRosClient: (await import('./ros/testing/FakeRosClient')).FakeRosClient,
}));
vi.mock('./emulator/EmulatorPane', () => ({ EmulatorPane: pane('emulator') }));
vi.mock('./visualizer/VisualizerPane', () => ({ VisualizerPane: pane('visualizer') }));

describe('App', () => {
  beforeEach(() => {
    vi.stubGlobal('kairos', { container: { getState: async () => 'idle', onStateChange: () => () => {} } });
    // React logs what was thrown, with where it was.
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each([
    ['emulator', 'visualizer'],
    ['visualizer', 'emulator'],
  ])('keeps the header and the other pane when the %s cannot be drawn', async (name, other) => {
    broken.pane = name;

    render(<App />);
    await act(async () => {});

    expect(screen.getByRole('alert')).toHaveTextContent(`${name} broke`);
    expect(screen.getByText(`${other} drawn`)).toBeInTheDocument();
    expect(screen.getByRole('banner')).toBeInTheDocument();
  });
});
