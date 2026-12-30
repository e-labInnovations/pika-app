/**
 * Category colours: `bgColor` is the tile colour, `color` the icon drawn on it (often white).
 * Charts need the tile colour; a near-white icon colour would draw white slices and bars.
 */
const PALETTE = ["#4d8eff", "#f59e0b", "#10b981", "#ec4899", "#8b5cf6", "#06b6d4", "#f97316", "#84cc16"];

type Colored = { color?: string | null; bgColor?: string | null };

function hex6(c: string | null | undefined): string | null {
  if (!c) return null;
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})([0-9a-f]{2})?$/i.exec(c.trim());
  if (!m) return null;
  const h = m[1].length === 3 ? m[1].split("").map((x) => x + x).join("") : m[1];
  return `#${h.toLowerCase()}`;
}

/** True for colours too light to show on the app's light text / white backgrounds (lum > 0.8). */
export function isNearWhite(c: string | null | undefined): boolean {
  const h = hex6(c);
  if (!h) return false;
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.8;
}

/** The colour to draw a category with in a chart (slice, bar, dot). */
export function categoryAccent(c: Colored, index: number): string {
  const bg = hex6(c.bgColor);
  if (bg && !isNearWhite(bg)) return bg;
  const fg = hex6(c.color);
  if (fg && !isNearWhite(fg)) return fg;
  return PALETTE[index % PALETTE.length];
}

/** Icon tile: background and icon colour, matching the category's own look where it has one. */
export function categoryTile(c: Colored, index: number): { bg: string; icon: string } {
  const bg = hex6(c.bgColor);
  if (bg && !isNearWhite(bg)) return { bg, icon: hex6(c.color) ?? "#ffffff" };
  const accent = categoryAccent(c, index);
  return { bg: `${accent}22`, icon: accent };
}
