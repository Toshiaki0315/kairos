/** The colors an LED lights up in and a color sensor tells apart (kairos_nodes/colors.py). */
export const LED_COLORS = ['red', 'blue', 'green', 'yellow', 'orange', 'white'] as const;
/** What can be in front of a color sensor: an LED color, or black. */
export const OBJECT_COLORS = [...LED_COLORS, 'black'] as const;
export type ColorName = (typeof OBJECT_COLORS)[number];

export const COLOR_LABELS: Record<ColorName, string> = {
  red: '赤',
  blue: '青',
  green: '緑',
  yellow: '黄',
  orange: 'オレンジ',
  white: '白',
  black: '黒',
};

/** How the app draws each color: a little softer than pure RGB, so it reads on a dark screen. */
export const COLOR_CSS: Record<ColorName, string> = {
  red: '#ff453a',
  blue: '#409cff',
  green: '#32d74b',
  yellow: '#ffd60a',
  orange: '#ff9f0a',
  white: '#f5f5f7',
  black: '#000000',
};

export function isColorName(value: unknown): value is ColorName {
  return typeof value === 'string' && (OBJECT_COLORS as readonly string[]).includes(value);
}

/** CSS for a std_msgs/ColorRGBA whose channels run from 0 to 1; no color if one is no number. */
export function rgbCss({ r, g, b }: { r: number; g: number; b: number }): string {
  if ([r, g, b].some(Number.isNaN)) return 'transparent';
  const channel = (value: number) => Math.round(Math.min(1, Math.max(0, value)) * 255);
  return `rgb(${channel(r)}, ${channel(g)}, ${channel(b)})`;
}
