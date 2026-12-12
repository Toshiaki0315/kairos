// @vitest-environment jsdom
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Inspector } from './Inspector';

const topic = { name: '/sensor/distance', type: 'std_msgs/msg/Float32' };

describe('Inspector', () => {
  it('explains how to select a topic when nothing is selected', () => {
    render(<Inspector topic={null} stats={null} />);
    expect(screen.getByText(/クリック/)).toBeInTheDocument();
  });

  it('shows the topic, message type, rate and count', () => {
    render(<Inspector topic={topic} stats={{ latest: { data: 25 }, count: 31, rateHz: 9.96, lastReceivedAt: 0 }} />);

    expect(screen.getByRole('heading', { name: '/sensor/distance' })).toBeInTheDocument();
    expect(screen.getByText('std_msgs/msg/Float32')).toBeInTheDocument();
    expect(screen.getByTestId('topic-rate')).toHaveTextContent('10.0 Hz');
    expect(screen.getByTestId('topic-count')).toHaveTextContent('31');
  });

  it('shows the latest payload as formatted JSON', () => {
    render(<Inspector topic={topic} stats={{ latest: { data: 25 }, count: 1, rateHz: 0, lastReceivedAt: 0 }} />);
    expect(screen.getByTestId('topic-payload').textContent).toBe(JSON.stringify({ data: 25 }, null, 2));
  });

  it('says when no message has been received yet', () => {
    render(<Inspector topic={topic} stats={{ latest: null, count: 0, rateHz: 0, lastReceivedAt: null }} />);
    expect(screen.getByTestId('topic-payload')).toHaveTextContent('未受信');
  });

  describe('the value chart', () => {
    const NOW = 50_000;
    const twist = (x: number, z: number) => ({ linear: { x }, angular: { z } });
    const histories: Record<string, unknown[]> = {
      '/sensor/distance': [{ data: 30 }, { data: 25 }],
      '/cmd_vel': [twist(0.5, 0), twist(0.5, 0.1)],
      '/color': [{ data: 'red' }],
    };
    const historyOf = (name: string) =>
      (histories[name] ?? []).map((message, i, all) => ({ time: NOW - (all.length - 1 - i) * 100, message }));
    const inspector = (name: string) => (
      <Inspector
        topic={{ name, type: 'any' }}
        stats={{ latest: histories[name]?.at(-1) ?? null, count: 1, rateHz: 0, lastReceivedAt: 0 }}
        now={NOW}
        historyOf={historyOf}
      />
    );
    const charts = () => screen.queryAllByRole('figure').map((f) => f.getAttribute('aria-label'));
    const chart = (name: string) => screen.getByRole('figure', { name });

    it('shows how the topic\'s value changed', () => {
      render(inspector('/sensor/distance'));
      expect(within(chart('/sensor/distance の data の推移')).getByTestId('chart-latest')).toHaveTextContent('25');
      // With a single number there is nothing to pick.
      expect(screen.queryByRole('combobox', { name: 'グラフにする値' })).not.toBeInTheDocument();
    });

    it('lets the learner pick which number of the message to show, and remembers it for the topic', () => {
      const { rerender } = render(inspector('/cmd_vel'));
      expect(charts()).toEqual(['/cmd_vel の linear.x の推移']);

      fireEvent.change(screen.getByRole('combobox', { name: 'グラフにする値' }), { target: { value: 'angular.z' } });
      expect(within(chart('/cmd_vel の angular.z の推移')).getByTestId('chart-latest')).toHaveTextContent('0.1');

      rerender(inspector('/sensor/distance'));
      expect(charts()).toEqual(['/sensor/distance の data の推移']);
      rerender(inspector('/cmd_vel'));
      expect(charts()).toEqual(['/cmd_vel の angular.z の推移']);
    });

    it('has no chart for a message without numbers, or before the first one', () => {
      const { rerender } = render(inspector('/color'));
      expect(charts()).toEqual([]);
      rerender(inspector('/quiet'));
      expect(charts()).toEqual([]);
    });

    it('keeps a chart to compare with the next topic, until it is let go', () => {
      const { rerender } = render(inspector('/sensor/distance'));
      fireEvent.click(screen.getByRole('button', { name: '残して比べる' }));
      // The chart itself stays the only one until another topic is picked.
      expect(charts()).toEqual(['/sensor/distance の data の推移']);

      rerender(inspector('/cmd_vel'));
      expect(charts()).toEqual(['/sensor/distance の data の推移', '/cmd_vel の linear.x の推移']);

      // Also when nothing is selected.
      rerender(<Inspector topic={null} stats={null} now={NOW} historyOf={historyOf} />);
      expect(charts()).toEqual(['/sensor/distance の data の推移']);

      fireEvent.click(screen.getByRole('button', { name: '外す' }));
      expect(charts()).toEqual([]);
    });

    it('points at the same time in both charts', () => {
      const { rerender } = render(inspector('/sensor/distance'));
      fireEvent.click(screen.getByRole('button', { name: '残して比べる' }));
      rerender(inspector('/cmd_vel'));

      const plot = screen.getAllByTestId('chart-plot')[1];
      plot.getBoundingClientRect = () => ({ left: 0, width: 300 }) as DOMRect;
      fireEvent.mouseMove(plot, { clientX: 300 });

      expect(screen.getAllByTestId('chart-tooltip').map((t) => t.textContent)).toEqual(['250.0 秒前', '0.50.0 秒前']);
    });
  });
});
