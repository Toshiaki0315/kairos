// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FakeRosClient } from '../ros/testing/FakeRosClient';
import { setDeviceTopic } from '../ros/wiring';
import { LedCard } from './LedCard';
import { renderCard } from './testing/renderCard';

const ledCard = (name: string) => screen.getByRole('region', { name: `LED ${name}` });

describe('LedCard', () => {
  it('follows an input that was rewired from somewhere else, such as a line drawn in the graph', async () => {
    const { client } = renderCard(LedCard, 'desk');
    const state = within(ledCard('desk')).getByTestId('led-state');

    await act(() => setDeviceTopic(client, '/leds/desk', 'topic', '/switches/door/pressed'));
    act(() => client.emit('/switches/door/pressed', { data: true }));

    expect(state).toHaveTextContent('点灯');
    expect(within(ledCard('desk')).getByText('/switches/door/pressed')).toBeInTheDocument();
  });

  it('lights an LED while its input topic says true', () => {
    const { client } = renderCard(LedCard, 'desk');
    const lamp = within(ledCard('desk')).getByTestId('led-state');
    expect(lamp).toHaveTextContent('消灯');

    act(() => client.emit('/leds/desk/on', { data: true }));
    expect(lamp).toHaveTextContent('点灯');

    act(() => client.emit('/leds/desk/on', { data: false }));
    expect(lamp).toHaveTextContent('消灯');
  });

  it('picks the color an LED lights up in, and lights the lamp in it', async () => {
    const { client } = renderCard(LedCard, 'desk');
    const card = within(ledCard('desk'));
    const select = card.getByRole('combobox', { name: 'LED desk の色' });
    expect([...select.querySelectorAll('option')].map((o) => o.textContent)).toEqual(['赤', '青', '緑', '黄', 'オレンジ', '白']);
    expect(select).toHaveValue('red');

    fireEvent.change(select, { target: { value: 'blue' } });
    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith('/leds/desk', 'color', 'blue'));
    act(() => client.emit('/leds/desk/on', { data: true }));
    expect(card.getByTestId('led-lamp')).toHaveAttribute('data-color', 'blue');
    expect(card.getByTestId('led-state')).toHaveTextContent('点灯');
    expect(card.getByText('/leds/desk/light')).toBeInTheDocument();
  });

  it('starts the color of an LED from the one the node already has', async () => {
    const client = new FakeRosClient();
    client.params.set('/leds/desk:color', 'green');
    renderCard(LedCard, 'desk', { client });

    await waitFor(() => expect(screen.getByRole('combobox', { name: 'LED desk の色' })).toHaveValue('green'));
  });

  it('remaps an LED onto a switch output', async () => {
    const { client } = renderCard(LedCard, 'desk');
    const card = within(ledCard('desk'));
    fireEvent.click(card.getByRole('button', { name: 'LED desk の結線を変更' }));

    fireEvent.change(card.getByRole('textbox', { name: 'LED desk の入力トピック' }), {
      target: { value: '/switches/door/pressed' },
    });
    fireEvent.click(card.getByRole('button', { name: '適用' }));

    await waitFor(() => expect(client.subscriberCount('/switches/door/pressed')).toBe(1));
    expect(client.setParameter).toHaveBeenCalledWith('/leds/desk', 'topic', '/switches/door/pressed');
    act(() => client.emit('/switches/door/pressed', { data: true }));
    expect(card.getByTestId('led-state')).toHaveTextContent('点灯');
  });
});
