// @vitest-environment jsdom
import { act, fireEvent, screen } from '@testing-library/react';
import type { ComponentType } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { FakeRosClient } from '../ros/testing/FakeRosClient';
import { ServiceConnectionLostError } from '../ros/types';
import { ConverterCard } from './ConverterCard';
import { LedCard } from './LedCard';
import { SafetyControllerCard } from './SafetyControllerCard';
import { SensorCard } from './SensorCard';
import { SwitchCard } from './SwitchCard';
import { renderCard, type DeviceCardProps } from './testing/renderCard';

const lost = async () => {
  throw new ServiceConnectionLostError('/node/get_parameters');
};

const SafetyCard = ({ client, onError }: DeviceCardProps) => (
  <SafetyControllerCard client={client} running connected inputs={[]} onError={onError} onKill={vi.fn()} onStart={vi.fn()} />
);

describe('cards when the connection ends', () => {
  it.each<[string, ComponentType<DeviceCardProps>]>([
    ['switch', SwitchCard],
    ['LED', LedCard],
    ['distance sensor', SensorCard],
    ['converter', ConverterCard],
    ['safety controller', SafetyCard],
  ])('says nothing about what the %s was reading: it reads again once connected', async (_, Card) => {
    const client = new FakeRosClient();
    client.getParameter.mockImplementation(lost);

    const { onError } = renderCard(Card, 'x', { client });
    await act(async () => {});

    expect(client.getParameter).toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
  });

  it('says that a change may not have arrived, and lets go of the button', async () => {
    const { client, onError } = renderCard(SwitchCard, 'door');
    await act(async () => {});
    client.setParameter.mockRejectedValueOnce(new ServiceConnectionLostError('/switches/door/set_parameters'));
    const button = screen.getByRole('button', { name: 'スイッチ door を押す' });

    await act(async () => void fireEvent.click(button));

    expect(onError).toHaveBeenCalledWith('接続が切れました。/switches/door/set_parameters の結果は受け取れません。');
    expect(button).toBeEnabled();
  });
});
