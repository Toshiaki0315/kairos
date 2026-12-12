// @vitest-environment jsdom
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ValueChart, type ValueChartProps } from './ValueChart';

const NOW = 100_000;
const ago = (seconds: number, value: number | null) => ({ time: NOW - seconds * 1000, value });

function setup(props: Partial<ValueChartProps> = {}) {
  const onHover = vi.fn();
  render(
    <ValueChart
      topic="/sensors/front/distance"
      field="data"
      points={[ago(1, 80), ago(0.5, 60), ago(0, 40)]}
      now={NOW}
      hoverAt={null}
      onHover={onHover}
      {...props}
    />,
  );
  return { onHover, chart: screen.getByRole('figure', { name: '/sensors/front/distance の data の推移' }) };
}

describe('ValueChart', () => {
  it('draws the values as one line, with the latest value and round numbers on the axis', () => {
    const { chart } = setup();
    expect(chart.querySelectorAll('.value-line')).toHaveLength(1);
    expect(within(chart).getByTestId('chart-latest')).toHaveTextContent('40');
    expect([...chart.querySelectorAll('.chart-tick')].map((t) => t.textContent)).toEqual(['40', '60', '80']);
    expect(chart).toHaveTextContent('30 秒前');
    expect(chart).toHaveTextContent('いま');
  });

  it('puts now at the right edge and 30 seconds ago at the left', () => {
    const { chart } = setup({ points: [ago(30, 0), ago(29, 10)] });
    expect(chart.querySelector('.value-line')!.getAttribute('d')).toMatch(/^M0 100 L3\.33\d* 0$/);
  });

  it('breaks the line where the topic went silent', () => {
    const { chart } = setup({ points: [ago(10, 80), ago(9.5, 80), ago(1, 40), ago(0.5, 40)] });
    expect(chart.querySelectorAll('.value-line')).toHaveLength(2);
  });

  it('names a boolean true and false', () => {
    const { chart } = setup({ boolean: true, points: [ago(1, 0), ago(0, 1)] });
    expect(within(chart).getByTestId('chart-latest')).toHaveTextContent('true');
    expect([...chart.querySelectorAll('.chart-tick')].map((t) => t.textContent)).toEqual(['false', 'true']);
  });

  it('says when nothing came in the last 30 seconds', () => {
    const { chart } = setup({ points: [] });
    expect(chart).toHaveTextContent('この 30 秒は値が届いていません');
    expect(chart.querySelector('.value-line')).toBeNull();
  });

  it('tells where the pointer is, as a time before now', () => {
    const { chart, onHover } = setup();
    const plot = within(chart).getByTestId('chart-plot');
    vi.spyOn(plot, 'getBoundingClientRect').mockReturnValue({ left: 100, width: 300 } as DOMRect);

    fireEvent.mouseMove(plot, { clientX: 250 });
    expect(onHover).toHaveBeenLastCalledWith(15_000);
    fireEvent.mouseLeave(plot);
    expect(onHover).toHaveBeenLastCalledWith(null);
  });

  it('shows the value nearest to that time', () => {
    const { chart } = setup({ hoverAt: 520 });
    expect(within(chart).getByTestId('chart-tooltip')).toHaveTextContent('60');
    expect(within(chart).getByTestId('chart-tooltip')).toHaveTextContent('0.5 秒前');
  });

  it('says there was no value where the topic was silent', () => {
    const { chart } = setup({ hoverAt: 12_000 });
    expect(within(chart).getByTestId('chart-tooltip')).toHaveTextContent('値なし');
    expect(within(chart).getByTestId('chart-tooltip')).toHaveTextContent('12.0 秒前');
  });
});
