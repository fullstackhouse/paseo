import type { RasterImageDimensions } from "@/assistant-image/raster-dimensions";
import { createContext } from "react";

/** Display size an HTML image declares, as CSS lengths. */
export interface MarkdownImageSize {
  width: string | null;
  height: string | null;
}

/**
 * Declared sizes of the rendered document's images, by the URL each one displays. Null in the chat
 * timeline, where every block image keeps a fixed box: the size of an image is unknown until it
 * loads, and a box that changed then would move the text being read.
 */
export const MarkdownImageSizesContext = createContext<ReadonlyMap<
  string,
  MarkdownImageSize
> | null>(null);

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

/**
 * Fragment that tells the native renderers the size to draw a block image at, so they lay it out
 * before it loads. `cpp/parser/MD4CParser.cpp` in the Markdown library strips it from the URL.
 */
export function nativeImageSizeFragment(
  natural: RasterImageDimensions,
  declared: MarkdownImageSize | null,
): string {
  const scale = Math.min(
    1,
    (pixels(declared?.width) ?? natural.width) / natural.width,
    (pixels(declared?.height) ?? natural.height) / natural.height,
  );
  const [width, height] = [natural.width, natural.height].map((side) =>
    Math.max(1, Math.round(side * scale)),
  );
  return `#paseo-image-size=${width}x${height}`;
}

// A percentage refers to a column whose width only the native layout knows.
function pixels(length: string | null | undefined): number | null {
  return length?.endsWith("px") ? Number.parseFloat(length) : null;
}
