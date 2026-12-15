// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FakeRosClient } from '../ros/testing/FakeRosClient';
import { SensorCard } from './SensorCard';
import { renderCard } from './testing/renderCard';

const slider = (name: string) => screen.getByRole('slider', { name: `距離センサー ${name} の距離` });

describe('SensorCard', () => {
  it('sets the distance parameter of the sensor whose slider moves', async () => {
    const { client } = renderCard(SensorCard, 'front');
    renderCard(SensorCard, 'rear', { client });

    fireEvent.change(slider('rear'), { target: { value: '15' } });

    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith('/sensors/rear', 'distance', 15));
  });

  it('shows the distance each sensor publishes', () => {
    const { client } = renderCard(SensorCard, 'front');
    renderCard(SensorCard, 'rear', { client });

    act(() => client.emit('/sensors/rear/distance', { data: 25 }));

    expect(screen.getByTestId('measured-distance-rear')).toHaveTextContent('25.0 cm');
    expect(screen.getByTestId('measured-distance-front')).toHaveTextContent('—');
  });

  it('remaps the output topic of a sensor and follows it', async () => {
    const { client } = renderCard(SensorCard, 'front');
    fireEvent.click(screen.getByRole('button', { name: '距離センサー front の結線を変更' }));

    fireEvent.change(screen.getByRole('textbox', { name: '距離センサー front の出力トピック' }), {
      target: { value: '/my_custom_distance' },
    });
    fireEvent.click(screen.getByRole('button', { name: '適用' }));

    await waitFor(() =>
      expect(client.setParameter).toHaveBeenCalledWith('/sensors/front', 'topic', '/my_custom_distance'),
    );
    await waitFor(() => expect(client.subscriberCount('/my_custom_distance')).toBe(1));
    expect(client.subscriberCount('/sensors/front/distance')).toBe(0);
    act(() => client.emit('/my_custom_distance', { data: 12 }));
    expect(screen.getByTestId('measured-distance-front')).toHaveTextContent('12.0 cm');
  });

  it('follows the topic the sensor was already remapped to', async () => {
    const client = new FakeRosClient();
    client.params.set('/sensors/front:topic', '/custom/distance');

    renderCard(SensorCard, 'front', { client });

    await waitFor(() => expect(client.subscriberCount('/custom/distance')).toBe(1));
  });
});
