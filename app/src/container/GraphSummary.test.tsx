// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { deviceGraph } from '../test/rosGraphFixtures';
import { GraphSummary } from './GraphSummary';

describe('GraphSummary', () => {
  it('counts the nodes and topics in the graph and the topics with several publishers', () => {
    const graph = deviceGraph(['front', 'rear'], ['main']);
    graph.topics[0].publishers = 2;

    render(<GraphSummary graph={graph} />);

    expect(screen.getByText('ノード').nextSibling).toHaveTextContent('4');
    expect(screen.getByText('トピック').nextSibling).toHaveTextContent('3');
    expect(screen.getByText('⚠ Publisher 重複 1')).toBeInTheDocument();
  });

  it('shows nothing until the graph is known', () => {
    const { container } = render(<GraphSummary graph={null} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('leaves out the warning when every topic has one publisher', () => {
    render(<GraphSummary graph={deviceGraph(['front'], ['main'])} />);
    expect(screen.queryByText(/重複/)).not.toBeInTheDocument();
  });
});
