import type { DiffExpanderIcon } from "./types";

/** Side of the square the expander icon is drawn in, in points. */
export const EXPANDER_ICON_SIZE = 14;

/** Icon colour on the hovered gutter, which is filled with the selection blue. */
export const EXPANDER_HOVER_FOREGROUND = "#ffffff";

/** A straight stroke, `[x1, y1, x2, y2]`, in units of a 16 × 16 box. */
export type ExpanderStroke = readonly [number, number, number, number];

const DOTTED = (y: number): ExpanderStroke[] => [
  [1.5, y, 3, y],
  [5.5, y, 7, y],
  [9, y, 10.5, y],
  [13, y, 14.5, y],
];

const UP_ARROW = (top: number, bottom: number): ExpanderStroke[] => [
  [8, top, 8, bottom],
  [4.5, top + 3.5, 8, top],
  [8, top, 11.5, top + 3.5],
];

const DOWN_ARROW = (top: number, bottom: number): ExpanderStroke[] => [
  [8, top, 8, bottom],
  [4.5, bottom - 3.5, 8, bottom],
  [8, bottom, 11.5, bottom - 3.5],
];

const STROKES: Record<DiffExpanderIcon, ExpanderStroke[]> = {
  up: [...UP_ARROW(2, 10), ...DOTTED(14)],
  down: [...DOTTED(2), ...DOWN_ARROW(6, 14)],
  both: [...UP_ARROW(0.5, 5.5), ...DOTTED(8), ...DOWN_ARROW(10.5, 15.5)],
};

/**
 * Strokes of GitHub's fold arrows: up over a dotted line, down under one, or both around one
 * when the next click reveals the whole gap.
 */
export function expanderIconStrokes(icon: DiffExpanderIcon): readonly ExpanderStroke[] {
  "worklet";
  return STROKES[icon];
}
