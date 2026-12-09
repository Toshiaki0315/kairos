import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ModeSwitch } from './ModeSwitch';

// @vitest-environment jsdom

describe('ModeSwitch', () => {
  it('shows the sandbox mode and switches to missions', () => {
    const onChange = vi.fn();
    render(<ModeSwitch mode="sandbox" onChange={onChange} />);
    const button = screen.getByRole('button', { name: /Sandbox \/ 自由実験モード/ });
    expect(button).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(button);

    expect(onChange).toHaveBeenCalledWith('mission');
  });

  it('shows the mission mode and switches back', () => {
    const onChange = vi.fn();
    render(<ModeSwitch mode="mission" onChange={onChange} />);
    const button = screen.getByRole('button', { name: /Mission \/ 学習ミッション/ });
    expect(button).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(button);

    expect(onChange).toHaveBeenCalledWith('sandbox');
  });
});
