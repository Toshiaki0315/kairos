// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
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
});
