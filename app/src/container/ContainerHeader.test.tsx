import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ContainerHeader } from './ContainerHeader';

// @vitest-environment jsdom

describe('ContainerHeader', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'kairos', {
      configurable: true,
      value: {
        container: {
          getState: vi.fn(async () => 'running'),
          onStateChange: vi.fn(() => () => {}),
          start: vi.fn(async () => ({ ok: true })),
          stop: vi.fn(async () => ({ ok: true })),
        },
      },
    });
  });

  afterEach(() => {
    Reflect.deleteProperty(window, 'kairos');
  });

  it('leaves the app name to the title bar and starts with the mode and the status', async () => {
    render(<ContainerHeader rosState="connected" graph={null} mode="sandbox" onModeChange={() => {}} />);

    await waitFor(() => expect(screen.getByText('ROS 2 稼働中')).toBeInTheDocument());
    expect(screen.queryByText('KaiRos')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
    expect(screen.getByRole('banner').firstElementChild).toHaveTextContent('Sandbox / 自由実験モード');
  });
});
