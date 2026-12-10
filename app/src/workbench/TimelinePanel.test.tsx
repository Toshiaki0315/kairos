// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TimelinePanel } from './TimelinePanel';

const START = new Date(2026, 0, 2, 9, 0, 0).getTime();

const events = () => within(screen.getByRole('list', { name: 'できごと' })).getAllByRole('listitem').map((li) => li.textContent);
const laneNames = () =>
  within(screen.getByRole('list', { name: 'ノードごとの帯' }))
    .getAllByRole('listitem')
    .map((li) => li.getAttribute('data-node'));
const lane = (node: string) =>
  within(screen.getByRole('list', { name: 'ノードごとの帯' }))
    .getAllByRole('listitem')
    .find((li) => li.getAttribute('data-node') === node)!;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(START);
});
afterEach(() => vi.useRealTimers());

describe('TimelinePanel', () => {
  it('waits for the graph before it shows anything', () => {
    render(<TimelinePanel nodes={null} />);

    expect(screen.getByText(/ROS 2 を起動すると/)).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'できごと' })).not.toBeInTheDocument();
  });

  it('lists the nodes that were running when it first saw the graph', () => {
    render(<TimelinePanel nodes={['/sensors/front', '/device_manager']} />);

    expect(events()).toEqual(['09:00:00+0.0 s稼働中/device_manager基盤', '09:00:00+0.0 s稼働中/sensors/frontデバイス']);
    expect(laneNames()).toEqual(['/device_manager', '/sensors/front']);
  });

  it('adds a line when a node starts and when one ends, with the time since the first line', () => {
    const { rerender } = render(<TimelinePanel nodes={['/sensors/front']} />);

    act(() => vi.advanceTimersByTime(2500));
    rerender(<TimelinePanel nodes={['/sensors/front', '/sensors/rear']} />);
    act(() => vi.advanceTimersByTime(4000));
    rerender(<TimelinePanel nodes={['/sensors/rear']} />);

    expect(events()).toEqual([
      '09:00:00+0.0 s稼働中/sensors/frontデバイス',
      '09:00:02+2.5 s起動/sensors/rearデバイス',
      '09:00:06+6.5 s終了/sensors/frontデバイス',
    ]);
  });

  it('draws a bar for each node: growing while it runs, fixed once it has ended', () => {
    const { rerender } = render(<TimelinePanel nodes={['/a']} />);
    act(() => vi.advanceTimersByTime(5000));
    rerender(<TimelinePanel nodes={['/a', '/b']} />);
    act(() => vi.advanceTimersByTime(5000));
    rerender(<TimelinePanel nodes={['/b']} />);

    // 10 seconds in all: /a ran for the whole of it, /b for the second half.
    const a = lane('/a').querySelector<HTMLElement>('.timeline-bar')!;
    const b = lane('/b').querySelector<HTMLElement>('.timeline-bar')!;
    expect(a.style.left).toBe('0%');
    expect(a.style.width).toBe('100%');
    expect(a).not.toHaveClass('running');
    expect(b.style.left).toBe('50%');
    expect(b.style.width).toBe('50%');
    expect(b).toHaveClass('running');

    // Time goes on: the ended bar keeps its length in seconds, so it takes less of the width.
    act(() => vi.advanceTimersByTime(10_000));
    expect(lane('/a').querySelector<HTMLElement>('.timeline-bar')!.style.width).toBe('50%');
    expect(lane('/b').querySelector<HTMLElement>('.timeline-bar')!.style.width).toBe('75%');
  });

  it('keeps the timeline while the graph is unknown, and goes on from what it knew', () => {
    const { rerender } = render(<TimelinePanel nodes={['/a', '/b']} />);
    act(() => vi.advanceTimersByTime(1000));

    rerender(<TimelinePanel nodes={null} />);
    expect(events()).toHaveLength(2);

    act(() => vi.advanceTimersByTime(1000));
    rerender(<TimelinePanel nodes={['/b', '/c']} />);
    expect(events().slice(2)).toEqual(['09:00:02+2.0 s起動/c外部', '09:00:02+2.0 s終了/a外部']);
  });

  it('starts over when cleared: what is running now becomes the first lines', () => {
    const { rerender } = render(<TimelinePanel nodes={['/a']} />);
    act(() => vi.advanceTimersByTime(3000));
    rerender(<TimelinePanel nodes={['/a', '/b']} />);

    fireEvent.click(screen.getByRole('button', { name: 'クリア' }));

    expect(events()).toEqual(['09:00:03+0.0 s稼働中/a外部', '09:00:03+0.0 s稼働中/b外部']);
  });

  it('keeps the newest line in view', () => {
    const { rerender } = render(<TimelinePanel nodes={['/a']} />);
    const list = screen.getByRole('list', { name: 'できごと' });
    Object.defineProperty(list, 'scrollHeight', { configurable: true, value: 480 });

    rerender(<TimelinePanel nodes={['/a', '/b']} />);

    expect(list.scrollTop).toBe(480);
  });

  it('says how many nodes are running', () => {
    render(<TimelinePanel nodes={['/a', '/b']} />);
    expect(screen.getByText('稼働中 2 ノード')).toBeInTheDocument();
  });
});
