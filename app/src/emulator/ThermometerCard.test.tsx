// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FakeRosClient } from '../ros/testing/FakeRosClient';
import { ThermometerCard } from './ThermometerCard';
import { renderCard } from './testing/renderCard';

const thermometerCard = (name: string) => screen.getByRole('region', { name: `温度センサー ${name}` });

describe('ThermometerCard', () => {
  it('sets a thermometer through its temperature parameter and shows what it publishes', async () => {
    const { client } = renderCard(ThermometerCard, 'room');
    const card = within(thermometerCard('room'));
    expect(card.getByTestId('measured-temperature-room')).toHaveTextContent('—');

    fireEvent.change(card.getByRole('slider', { name: '温度センサー room の温度' }), { target: { value: '35' } });
    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith('/thermometers/room', 'temperature', 35));
    expect(card.getByText('35 °C')).toBeInTheDocument();

    act(() => client.emit('/thermometers/room/temperature', { data: 35 }));
    expect(card.getByTestId('measured-temperature-room')).toHaveTextContent('35.0 °C');
  });

  it('starts a thermometer slider from the temperature the node already has', async () => {
    const client = new FakeRosClient();
    client.params.set('/thermometers/room:temperature', -5);
    renderCard(ThermometerCard, 'room', { client });

    await waitFor(() => expect(screen.getByRole('slider', { name: '温度センサー room の温度' })).toHaveValue('-5'));
  });
});
