import { ControlButton, Controls, useReactFlow, useStore, type AriaLabelConfig } from '@xyflow/react';

/** Far enough out for a graph of a dozen columns; React Flow's default (0.5) cuts wide graphs off. */
export const MIN_ZOOM = 0.1;
/** Showing the whole graph never enlarges it past its real size. */
export const FIT_VIEW_OPTIONS = { maxZoom: 1, minZoom: MIN_ZOOM };

/** Japanese names for React Flow's own controls (given to <ReactFlow ariaLabelConfig>). */
export const GRAPH_ARIA_LABELS: Partial<AriaLabelConfig> = {
  'controls.ariaLabel': 'グラフの表示',
  'controls.zoomIn.ariaLabel': '拡大',
  'controls.zoomOut.ariaLabel': '縮小',
  'controls.fitView.ariaLabel': '全体表示',
};

/**
 * Buttons in the graph's corner: zoom in and out, the whole graph, and the real size (100 %,
 * where the labels are as large as they are drawn), with the zoom as a percentage. Wheel, pinch,
 * drag and double click work as React Flow makes them.
 */
export function GraphZoomControls() {
  const { zoomTo } = useReactFlow();
  const zoom = useStore((state) => state.transform[2]);
  return (
    <Controls position="bottom-right" orientation="horizontal" showInteractive={false} fitViewOptions={FIT_VIEW_OPTIONS}>
      <ControlButton className="graph-zoom-real" onClick={() => void zoomTo(1)} title="等倍" aria-label="等倍">
        1:1
      </ControlButton>
      <span className="graph-zoom" role="note" aria-label="倍率">
        {Math.round(zoom * 100)}%
      </span>
    </Controls>
  );
}
