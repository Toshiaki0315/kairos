// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FakeRosClient } from '../ros/testing/FakeRosClient';
import { ConverterCard } from './ConverterCard';
import { renderCard } from './testing/renderCard';

const converterCard = (name: string) => screen.getByRole('region', { name: `変換ノード ${name}` });

describe('ConverterCard', () => {
  it('shows the input and output of a converter and its rule', async () => {
    const client = new FakeRosClient();
    client.params.set('/converters/hot:threshold', 30);
    renderCard(ConverterCard, 'hot', { client });
    const card = within(converterCard('hot'));
    await waitFor(() => expect(card.getByTestId('converter-rule')).toHaveTextContent('入力 >= 30 → true'));
    expect(card.getByTestId('converter-input')).toHaveTextContent('入力: —');
    expect(card.getByTestId('converter-output')).toHaveTextContent('出力: —');

    act(() => client.emit('/converters/hot/input', { data: 31.5 }));
    act(() => client.emit('/converters/hot/output', { data: true }));

    expect(card.getByTestId('converter-input')).toHaveTextContent('入力: 31.5');
    expect(card.getByTestId('converter-output')).toHaveTextContent('出力: true');
  });

  it('changes the threshold of a converter', async () => {
    const { client } = renderCard(ConverterCard, 'hot');
    const card = within(converterCard('hot'));

    fireEvent.change(card.getByRole('spinbutton', { name: '変換ノード hot のしきい値' }), { target: { value: '40.5' } });
    fireEvent.click(card.getByRole('button', { name: 'しきい値を設定' }));

    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith('/converters/hot', 'threshold', 40.5));
    await waitFor(() => expect(card.getByTestId('converter-rule')).toHaveTextContent('入力 >= 40.5 → true'));
  });

  it('keeps a threshold and a condition set before the first read of the converter\'s parameters came back', async () => {
    const client = new FakeRosClient();
    let finishRead = (_value: number) => {};
    client.getParameter.mockImplementation((_node: string, name: string) =>
      name === 'threshold'
        ? new Promise<number>((resolve) => (finishRead = resolve))
        : Promise.resolve('above'),
    );
    renderCard(ConverterCard, 'near', { client });
    const card = within(converterCard('near'));

    fireEvent.change(card.getByLabelText('変換ノード near の条件'), { target: { value: 'below' } });
    fireEvent.change(card.getByLabelText('変換ノード near のしきい値'), { target: { value: '20' } });
    fireEvent.click(card.getByRole('button', { name: 'しきい値を設定' }));
    await waitFor(() => expect(card.getByTestId('converter-rule')).toHaveTextContent('入力 <= 20 → true'));

    // The slow first read answers with what the node had when it was asked.
    await act(async () => finishRead(30));

    expect(card.getByTestId('converter-rule')).toHaveTextContent('入力 <= 20 → true');
    expect(card.getByLabelText('変換ノード near のしきい値')).toHaveValue(20);
  });

  it('switches a converter between "at or above" and "at or below"', async () => {
    const { client } = renderCard(ConverterCard, 'hot');
    const card = within(converterCard('hot'));
    const mode = card.getByRole('combobox', { name: '変換ノード hot の条件' });
    expect(mode).toHaveValue('above');

    fireEvent.change(mode, { target: { value: 'below' } });

    await waitFor(() => expect(client.setParameter).toHaveBeenCalledWith('/converters/hot', 'mode', 'below'));
    await waitFor(() => expect(card.getByTestId('converter-rule')).toHaveTextContent('入力 <= 30 → true'));
    expect(mode).toHaveValue('below');
  });

  it('starts from the mode the converter already has', async () => {
    const client = new FakeRosClient();
    client.params.set('/converters/hot:mode', 'below');
    client.params.set('/converters/hot:threshold', 20);
    renderCard(ConverterCard, 'hot', { client });
    const card = within(converterCard('hot'));

    await waitFor(() => expect(card.getByTestId('converter-rule')).toHaveTextContent('入力 <= 20 → true'));
    expect(card.getByRole('combobox', { name: '変換ノード hot の条件' })).toHaveValue('below');
  });

  it('keeps the mode when the converter rejects it', async () => {
    const client = new FakeRosClient();
    client.failSetParameterWith = 'mode must be one of: above, below';
    const { onError } = renderCard(ConverterCard, 'hot', { client });
    const card = within(converterCard('hot'));

    fireEvent.change(card.getByRole('combobox', { name: '変換ノード hot の条件' }), { target: { value: 'below' } });

    await waitFor(() => expect(onError).toHaveBeenCalledWith(expect.stringContaining('mode must be one of')));
    expect(card.getByTestId('converter-rule')).toHaveTextContent('入力 >= 30 → true');
  });

  it('remaps the input and the output of a converter separately', async () => {
    const { client } = renderCard(ConverterCard, 'hot');
    const card = within(converterCard('hot'));

    fireEvent.click(card.getByRole('button', { name: '変換ノード hot の入力トピックを変更' }));
    fireEvent.change(card.getByRole('textbox', { name: '変換ノード hot の入力トピック' }), {
      target: { value: '/thermometers/room/temperature' },
    });
    fireEvent.click(card.getByRole('button', { name: '適用' }));
    await waitFor(() => expect(client.subscriberCount('/thermometers/room/temperature')).toBe(1));
    expect(client.setParameter).toHaveBeenCalledWith('/converters/hot', 'topic', '/thermometers/room/temperature');

    fireEvent.click(card.getByRole('button', { name: '変換ノード hot の出力トピックを変更' }));
    fireEvent.change(card.getByRole('textbox', { name: '変換ノード hot の出力トピック' }), {
      target: { value: '/leds/desk/on' },
    });
    fireEvent.click(card.getByRole('button', { name: '適用' }));
    await waitFor(() => expect(client.subscriberCount('/leds/desk/on')).toBe(1));
    expect(client.setParameter).toHaveBeenCalledWith('/converters/hot', 'output_topic', '/leds/desk/on');
    expect(client.subscriberCount('/converters/hot/output')).toBe(0);
  });
});
