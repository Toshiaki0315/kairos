// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FakeRosClient } from '../ros/testing/FakeRosClient';
import { SwitchCard } from './SwitchCard';
import { renderCard } from './testing/renderCard';

const switchCard = (name: string) => screen.getByRole('region', { name: `スイッチ ${name}` });

describe('SwitchCard', () => {
  it('presses and releases a switch through its pressed parameter', async () => {
    const { client } = renderCard(SwitchCard, 'door');
    const button = within(switchCard('door')).getByRole('button', { name: 'スイッチ door を押す' });
    expect(button).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(button);
    await waitFor(() => expect(button).toHaveAttribute('aria-pressed', 'true'));
    expect(client.setParameter).toHaveBeenLastCalledWith('/switches/door', 'pressed', true);

    fireEvent.click(button);
    await waitFor(() => expect(button).toHaveAttribute('aria-pressed', 'false'));
    expect(client.setParameter).toHaveBeenLastCalledWith('/switches/door', 'pressed', false);
  });

  it('shows what a switch publishes on its own topic', () => {
    const { client } = renderCard(SwitchCard, 'door');
    const state = within(switchCard('door')).getByTestId('switch-state');
    expect(state).toHaveTextContent('受信値: —');

    act(() => client.emit('/switches/door/pressed', { data: true }));

    expect(state).toHaveTextContent('受信値: true');
  });

  it('starts from the pressed parameter the switch already has', async () => {
    const client = new FakeRosClient();
    client.params.set('/switches/door:pressed', true);
    renderCard(SwitchCard, 'door', { client });

    const button = within(switchCard('door')).getByRole('button', { name: 'スイッチ door を押す' });
    await waitFor(() => expect(button).toHaveAttribute('aria-pressed', 'true'));
  });
});
