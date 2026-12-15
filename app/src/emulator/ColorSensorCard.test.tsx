// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FakeRosClient } from '../ros/testing/FakeRosClient';
import { ColorSensorCard } from './ColorSensorCard';
import { renderCard } from './testing/renderCard';

const colorSensorCard = (name: string) => screen.getByRole('region', { name: `カラーセンサー ${name}` });

describe('ColorSensorCard', () => {
  it('sets what a color sensor sees and shows the color and the name it sends', async () => {
    const { client } = renderCard(ColorSensorCard, 'eye');
    const card = within(colorSensorCard('eye'));
    const select = card.getByRole('combobox', { name: 'カラーセンサー eye の前にある物の色' });
    expect([...select.querySelectorAll('option')].map((o) => o.textContent)).toEqual([
      '赤',
      '青',
      '緑',
      '黄',
      'オレンジ',
      '白',
      '黒',
    ]);
    expect(select).toHaveValue('white');
    expect(card.getByTestId('measured-color-eye')).toHaveTextContent('—');
    expect(card.getByText('/color_sensors/eye/input')).toBeInTheDocument();
    expect(card.getByText('/color_sensors/eye/color')).toBeInTheDocument();

    fireEvent.change(select, { target: { value: 'orange' } });
    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith('/color_sensors/eye', 'color', 'orange'));

    act(() => {
      client.emit('/color_sensors/eye/color', { r: 1, g: 0.5, b: 0, a: 1 });
      client.emit('/color_sensors/eye/name', { data: 'orange' });
    });
    expect(card.getByTestId('measured-color-eye')).toHaveTextContent('オレンジ（orange）');
    expect(card.getByTestId('measured-rgb-eye')).toHaveTextContent('r 1.00・g 0.50・b 0.00');
  });

  it('wires a color sensor to the light of an LED', async () => {
    const { client } = renderCard(ColorSensorCard, 'eye');
    const card = within(colorSensorCard('eye'));
    fireEvent.click(card.getByRole('button', { name: 'カラーセンサー eye の入力トピックを変更' }));
    fireEvent.change(card.getByRole('textbox', { name: 'カラーセンサー eye の入力トピック' }), {
      target: { value: '/leds/desk/light' },
    });
    fireEvent.click(card.getByRole('button', { name: '適用' }));

    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith('/color_sensors/eye', 'topic', '/leds/desk/light'));
  });

  it('starts what a color sensor sees from the color the node already has', async () => {
    const client = new FakeRosClient();
    client.params.set('/color_sensors/eye:color', 'black');
    renderCard(ColorSensorCard, 'eye', { client });

    await waitFor(() =>
      expect(screen.getByRole('combobox', { name: 'カラーセンサー eye の前にある物の色' })).toHaveValue('black'),
    );
  });
});
