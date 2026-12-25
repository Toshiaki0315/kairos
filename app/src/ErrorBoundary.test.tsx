// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { ErrorBoundary } from './ErrorBoundary';

let broken = true;
function Part() {
  if (broken) throw new TypeError('no toFixed here');
  return <p>drawn</p>;
}

describe('ErrorBoundary', () => {
  let consoleError: MockInstance;
  beforeEach(() => {
    broken = true;
    // React logs what was thrown, with where it was.
    consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => consoleError.mockRestore());

  it('keeps the rest of the window when one part cannot be drawn, and says which and why', () => {
    render(
      <>
        <ErrorBoundary part="Emulator">
          <Part />
        </ErrorBoundary>
        <p>the rest</p>
      </>,
    );

    expect(screen.getByText('the rest')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Emulator を表示できませんでした');
    expect(screen.getByRole('alert')).toHaveTextContent('no toFixed here');
  });

  it('draws the part again when asked to', () => {
    render(
      <ErrorBoundary part="Emulator">
        <Part />
      </ErrorBoundary>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'もう一度表示する' }));
    expect(screen.getByRole('alert')).toBeInTheDocument();

    broken = false;
    fireEvent.click(screen.getByRole('button', { name: 'もう一度表示する' }));
    expect(screen.getByText('drawn')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
