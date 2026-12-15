import { render } from '@testing-library/react';
import type { ComponentType } from 'react';
import { vi } from 'vitest';
import { FakeRosClient } from '../../ros/testing/FakeRosClient';
import type { RosClient } from '../../ros/types';

/** What every device card takes. */
export interface DeviceCardProps {
  client: RosClient;
  name: string;
  connected: boolean;
  onError: (message: string) => void;
  onRemove: () => void;
}

/**
 * Renders one device card by itself, connected unless told otherwise. Several cards can share a
 * client: pass the one the first call returned.
 */
export function renderCard(
  Card: ComponentType<DeviceCardProps>,
  name: string,
  options: { client?: FakeRosClient; connected?: boolean } = {},
) {
  const client = options.client ?? new FakeRosClient();
  const onError = vi.fn<(message: string) => void>();
  const onRemove = vi.fn<() => void>();
  const utils = render(
    <Card client={client} name={name} connected={options.connected ?? true} onError={onError} onRemove={onRemove} />,
  );
  return { client, onError, onRemove, ...utils };
}
