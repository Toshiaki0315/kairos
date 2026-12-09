import { useEffect, useEffectEvent, useRef } from 'react';

/**
 * Calls `fit` whenever the graph pane changes size after it was first measured, e.g. when the
 * mission panel appears above it. The first measurement is left to React Flow's own fitView,
 * which also waits for the nodes to be measured.
 */
export function useRefitOnResize(width: number, height: number, fit: () => void): void {
  const measured = useRef<{ width: number; height: number } | null>(null);
  const onResize = useEffectEvent(fit);

  useEffect(() => {
    if (width <= 0 || height <= 0) return;
    const previous = measured.current;
    measured.current = { width, height };
    if (previous && (previous.width !== width || previous.height !== height)) onResize();
  }, [width, height]);
}
