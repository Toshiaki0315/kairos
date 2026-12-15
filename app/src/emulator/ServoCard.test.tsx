// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ServoCard } from './ServoCard';
import { renderCard } from './testing/renderCard';

const servoCard = (name: string) => screen.getByRole('region', { name: `サーボ ${name}` });

describe('ServoCard', () => {
  it('turns a servo arm to the angle the servo reports, and shows the command next to it', () => {
    const { client } = renderCard(ServoCard, 'arm');
    const card = within(servoCard('arm'));
    expect(card.getByTestId('servo-command')).toHaveTextContent('指令: —');
    expect(card.getByTestId('servo-angle')).toHaveTextContent('実際の角度: —');
    expect(card.getByTestId('servo-arm')).toHaveAttribute('transform', 'rotate(-90 60 60)');

    act(() => client.emit('/servos/arm/angle', { data: 30 }));
    expect(card.getByTestId('servo-command')).toHaveTextContent('指令: 30.0°');
    // The arm follows what the servo reports, not the command.
    expect(card.getByTestId('servo-arm')).toHaveAttribute('transform', 'rotate(-90 60 60)');

    act(() => client.emit('/servos/arm/position', { data: 30 }));
    expect(card.getByTestId('servo-angle')).toHaveTextContent('実際の角度: 30°');
    expect(card.getByTestId('servo-arm')).toHaveAttribute('transform', 'rotate(-30 60 60)');
  });

  it('shows that a servo command past the end stop is out of range', () => {
    const { client } = renderCard(ServoCard, 'arm');
    const card = within(servoCard('arm'));

    act(() => client.emit('/servos/arm/angle', { data: 250 }));
    act(() => client.emit('/servos/arm/position', { data: 180 }));

    expect(card.getByTestId('servo-command')).toHaveTextContent('指令: 250.0°（範囲外）');
    expect(card.getByTestId('servo-angle')).toHaveTextContent('実際の角度: 180°');
  });

  it('keeps showing the reported angle of a servo whose input was remapped', async () => {
    const { client } = renderCard(ServoCard, 'arm');
    const card = within(servoCard('arm'));
    act(() => client.emit('/servos/arm/angle', { data: 30 }));
    fireEvent.click(card.getByRole('button', { name: 'サーボ arm の結線を変更' }));
    fireEvent.change(card.getByRole('textbox', { name: 'サーボ arm の入力トピック' }), {
      target: { value: '/sensors/front/distance' },
    });
    fireEvent.click(card.getByRole('button', { name: '適用' }));
    await waitFor(() => expect(client.subscriberCount('/sensors/front/distance')).toBe(1));

    // The command belongs to the old topic, so it is unknown until the new topic speaks.
    expect(card.getByTestId('servo-command')).toHaveTextContent('指令: —');
    act(() => client.emit('/servos/arm/position', { data: 50 }));
    expect(card.getByTestId('servo-angle')).toHaveTextContent('実際の角度: 50°');
  });

  it('remaps a servo onto a sensor output', async () => {
    const { client } = renderCard(ServoCard, 'arm');
    const card = within(servoCard('arm'));
    fireEvent.click(card.getByRole('button', { name: 'サーボ arm の結線を変更' }));
    fireEvent.change(card.getByRole('textbox', { name: 'サーボ arm の入力トピック' }), {
      target: { value: '/sensors/front/distance' },
    });
    fireEvent.click(card.getByRole('button', { name: '適用' }));

    await waitFor(() => expect(client.subscriberCount('/sensors/front/distance')).toBe(1));
    expect(client.setParameter).toHaveBeenCalledWith('/servos/arm', 'topic', '/sensors/front/distance');
  });
});
