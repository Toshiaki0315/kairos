// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { FakeRosClient } from '../ros/testing/FakeRosClient';
import type { ParameterValue } from '../ros/types';
import { LightSensorCard } from './LightSensorCard';
import { SensorCard } from './SensorCard';
import { SwitchCard } from './SwitchCard';
import { ThermometerCard } from './ThermometerCard';

/** A client whose parameter reads wait until the test answers them. */
function slowReads(client: FakeRosClient) {
  const answers = new Map<string, (value: ParameterValue) => void>();
  client.getParameter.mockImplementation(
    (_node: string, name: string) =>
      new Promise<ParameterValue | undefined>((resolve) => {
        answers.set(name, resolve);
      }),
  );
  return async (name: string, value: ParameterValue) => {
    await act(async () => {
      answers.get(name)?.(value);
    });
  };
}

const shared = { name: 'front', connected: true, onError: vi.fn(), onRemove: vi.fn() };

const sliders: [string, (client: FakeRosClient) => ReactElement, string, string][] = [
  ['SensorCard', (client) => <SensorCard client={client} {...shared} />, '距離センサー front の距離', 'distance'],
  ['ThermometerCard', (client) => <ThermometerCard client={client} {...shared} />, '温度センサー front の温度', 'temperature'],
  ['LightSensorCard', (client) => <LightSensorCard client={client} {...shared} />, '照度センサー front の明るさ', 'illuminance'],
];

describe.each(sliders)('%s', (_card, card, label, parameter) => {
  it('shows the value the node has', async () => {
    const client = new FakeRosClient();
    const answer = slowReads(client);
    render(card(client));

    await answer(parameter, 12);

    expect(screen.getByLabelText(label)).toHaveValue('12');
  });

  it('keeps a value set while the node was still being asked for its own', async () => {
    const client = new FakeRosClient();
    const answer = slowReads(client);
    render(card(client));

    fireEvent.change(screen.getByLabelText(label), { target: { value: '33' } });
    // The answer is what the node had before the change.
    await answer(parameter, 12);

    expect(screen.getByLabelText(label)).toHaveValue('33');
  });
});

describe('SwitchCard', () => {
  const button = () => screen.getByRole('button', { name: 'スイッチ front を押す' });

  it('shows the state the node has', async () => {
    const client = new FakeRosClient();
    const answer = slowReads(client);
    render(<SwitchCard client={client} {...shared} />);

    await answer('pressed', true);

    expect(button()).toHaveAttribute('aria-pressed', 'true');
  });

  it('stays pressed when the answer to the first read comes after the press', async () => {
    const client = new FakeRosClient();
    const answer = slowReads(client);
    render(<SwitchCard client={client} {...shared} />);

    await act(async () => {
      fireEvent.click(button());
    });
    await answer('pressed', false);

    expect(button()).toHaveAttribute('aria-pressed', 'true');
  });
});
