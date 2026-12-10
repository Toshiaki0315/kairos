// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { FakeRosClient } from '../ros/testing/FakeRosClient';
import type { Beeper } from './beeper';
import { BuzzerCard } from './BuzzerCard';

function setup(options: { audio?: boolean } = {}) {
  const client = new FakeRosClient();
  client.state = 'connected';
  const beeper: Beeper = { start: vi.fn(), stop: vi.fn(), close: vi.fn() };
  const createBeeper = vi.fn(() => (options.audio === false ? null : beeper));
  const utils = render(
    <BuzzerCard client={client} name="bell" connected onError={() => {}} onRemove={() => {}} createBeeper={createBeeper} />,
  );
  const input = (on: boolean) => act(() => client.emit('/buzzers/bell/on', { data: on }));
  return { beeper, createBeeper, input, ...utils };
}

const soundSwitch = () => screen.getByRole('checkbox', { name: 'ブザー bell の音を出す' });

describe('BuzzerCard sound', () => {
  it('is silent by default, even while the buzzer is on', () => {
    const { createBeeper, input } = setup();

    input(true);

    expect(soundSwitch()).not.toBeChecked();
    expect(screen.getByTestId('buzzer-state')).toHaveTextContent('鳴っている');
    expect(createBeeper).not.toHaveBeenCalled();
  });

  it('plays a tone while the buzzer is on, once the sound is switched on', () => {
    const { beeper, input } = setup();
    fireEvent.click(soundSwitch());
    expect(beeper.start).not.toHaveBeenCalled();

    input(true);
    expect(beeper.start).toHaveBeenCalledTimes(1);

    input(false);
    expect(beeper.stop).toHaveBeenCalled();
  });

  it('starts the tone at once when the sound is switched on while the buzzer is on', () => {
    const { beeper, input } = setup();
    input(true);

    fireEvent.click(soundSwitch());

    expect(beeper.start).toHaveBeenCalledTimes(1);
  });

  it('goes quiet and releases the audio device when the sound is switched off', () => {
    const { beeper, input } = setup();
    fireEvent.click(soundSwitch());
    input(true);

    fireEvent.click(soundSwitch());

    expect(beeper.close).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('buzzer-state')).toHaveTextContent('鳴っている');
  });

  it('releases the audio device when the buzzer is removed', () => {
    const { beeper, input, unmount } = setup();
    fireEvent.click(soundSwitch());
    input(true);

    unmount();

    expect(beeper.close).toHaveBeenCalledTimes(1);
  });

  it('cannot switch the sound on where there is no audio', () => {
    setup({ audio: false });

    fireEvent.click(soundSwitch());

    expect(soundSwitch()).not.toBeChecked();
    expect(screen.getByText('この環境では音を出せません')).toBeInTheDocument();
  });
});
