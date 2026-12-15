// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FakeRosClient } from '../ros/testing/FakeRosClient';
import { LightSensorCard } from './LightSensorCard';
import { renderCard } from './testing/renderCard';

const lightSensorCard = (name: string) => screen.getByRole('region', { name: `照度センサー ${name}` });

describe('LightSensorCard', () => {
  it('sets a light sensor through its illuminance parameter and shows what it publishes', async () => {
    const { client } = renderCard(LightSensorCard, 'window');
    const card = within(lightSensorCard('window'));
    expect(card.getByTestId('measured-illuminance-window')).toHaveTextContent('—');
    expect(card.getByText('/light_sensors/window/illuminance')).toBeInTheDocument();

    fireEvent.change(card.getByRole('slider', { name: '照度センサー window の明るさ' }), { target: { value: '80' } });
    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith('/light_sensors/window', 'illuminance', 80));
    expect(card.getByText('80 lx')).toBeInTheDocument();

    act(() => client.emit('/light_sensors/window/illuminance', { data: 80 }));
    expect(card.getByTestId('measured-illuminance-window')).toHaveTextContent('80 lx');
  });

  it('starts a light sensor slider from the illuminance the node already has', async () => {
    const client = new FakeRosClient();
    client.params.set('/light_sensors/window:illuminance', 120);
    renderCard(LightSensorCard, 'window', { client });

    await waitFor(() => expect(screen.getByRole('slider', { name: '照度センサー window の明るさ' })).toHaveValue('120'));
  });
});
