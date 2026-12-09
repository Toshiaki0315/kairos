// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useRefitOnResize } from './useRefitOnResize';

function setup(initial: { width: number; height: number }) {
  const fit = vi.fn();
  const hook = renderHook(({ width, height }) => useRefitOnResize(width, height, fit), { initialProps: initial });
  return { fit, resize: (width: number, height: number) => hook.rerender({ width, height }) };
}

describe('useRefitOnResize', () => {
  it('leaves the first measured size to the initial fitView', () => {
    const { fit } = setup({ width: 800, height: 600 });
    expect(fit).not.toHaveBeenCalled();
  });

  it('refits each time the size changes', () => {
    const { fit, resize } = setup({ width: 800, height: 600 });

    resize(800, 350);
    expect(fit).toHaveBeenCalledTimes(1);

    resize(1000, 350);
    expect(fit).toHaveBeenCalledTimes(2);
  });

  it('does not refit when the size stays the same', () => {
    const { fit, resize } = setup({ width: 800, height: 600 });
    resize(800, 600);
    expect(fit).not.toHaveBeenCalled();
  });

  it('ignores sizes before the pane has been measured', () => {
    const { fit, resize } = setup({ width: 0, height: 0 });

    resize(800, 600);
    expect(fit).not.toHaveBeenCalled();

    resize(800, 350);
    expect(fit).toHaveBeenCalledTimes(1);
  });
});
