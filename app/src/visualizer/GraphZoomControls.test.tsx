// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ReactFlow, ReactFlowProvider } from '@xyflow/react';
import { beforeAll, describe, expect, it } from 'vitest';
import { mockReactFlow } from '../test/reactFlowMocks';
import { GRAPH_ARIA_LABELS, GraphZoomControls } from './GraphZoomControls';

beforeAll(() => mockReactFlow());

function setup(zoom = 0.5) {
  return render(
    <ReactFlowProvider>
      <div style={{ width: 800, height: 400 }}>
        <ReactFlow
          nodes={[{ id: 'a', position: { x: 0, y: 0 }, data: { label: 'a' } }]}
          edges={[]}
          defaultViewport={{ x: 0, y: 0, zoom }}
          minZoom={0.1}
          ariaLabelConfig={GRAPH_ARIA_LABELS}
        >
          <GraphZoomControls />
        </ReactFlow>
      </div>
    </ReactFlowProvider>,
  );
}

describe('GraphZoomControls', () => {
  it('offers zooming out and in, the real size and the whole graph, with Japanese names', () => {
    setup();
    const panel = screen.getByLabelText('グラフの表示');
    for (const name of ['縮小', '拡大', '等倍', '全体表示']) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument();
      expect(panel).toContainElement(screen.getByRole('button', { name }));
    }
    expect(screen.queryByRole('button', { name: /Interactivity/ })).not.toBeInTheDocument();
  });

  it('shows the zoom as a percentage', () => {
    setup(0.5);
    expect(screen.getByLabelText('倍率')).toHaveTextContent('50%');
  });

  it('goes back to the real size (100%) with 等倍', async () => {
    setup(0.25);
    expect(screen.getByLabelText('倍率')).toHaveTextContent('25%');

    fireEvent.click(screen.getByRole('button', { name: '等倍' }));

    await waitFor(() => expect(screen.getByLabelText('倍率')).toHaveTextContent('100%'));
  });
});
