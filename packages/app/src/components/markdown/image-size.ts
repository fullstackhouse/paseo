import { createContext } from "react";

/** Display size an HTML image declares, as CSS lengths. */
export interface MarkdownImageSize {
  width: string | null;
  height: string | null;
}

/** Declared sizes of the rendered document's images, by the URL each one displays. */
export const MarkdownImageSizesContext = createContext<ReadonlyMap<string, MarkdownImageSize>>(
  new Map(),
);

/** Size from the `width` and `height` attributes of an `<img>`, or null when it declares none. */
export function parseMarkdownImageSize(
  attributes: Readonly<Record<string, string>>,
): MarkdownImageSize | null {
  const width = cssLength(attributes.width, /^(\d+(?:\.\d+)?)(px|%)?$/i);
  // The page has no height for a percentage to refer to.
  const height = cssLength(attributes.height, /^(\d+(?:\.\d+)?)(px)?$/i);
  return width || height ? { width, height } : null;
}

function cssLength(value: string | undefined, pattern: RegExp): string | null {
  const match = pattern.exec(value?.trim() ?? "");
  if (!match || Number(match[1]) === 0) return null;
  return `${Number(match[1])}${match[2]?.toLowerCase() ?? "px"}`;
}
