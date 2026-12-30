import {
  parseRasterImageDimensions,
  type RasterImageDimensions,
} from "@/assistant-image/raster-dimensions";

const DATA_IMAGE_PREFIX = /data:image\/[\w.+-]+;base64,/gi;
const NOT_BASE64 = /[^A-Za-z0-9+/=]/g;
// Shorter payloads cost less to parse than to swap.
const MIN_PAYLOAD_LENGTH = 1024;
const TOKEN = /paseoEmbeddedImage(\d+)End/g;

/**
 * Swaps the bytes of embedded images for short tokens. The Markdown parser reads one character at
 * a time, so a page of screenshots would otherwise freeze a phone's JS thread. Tokens
 * use letters and digits only, which no Markdown escaping changes.
 */
export function detachEmbeddedImages(source: string): {
  source: string;
  restore: (text: string) => string;
} {
  const payloads: string[] = [];
  let detached = "";
  let cursor = 0;
  for (const match of source.matchAll(DATA_IMAGE_PREFIX)) {
    const start = match.index + match[0].length;
    if (start < cursor) continue;
    NOT_BASE64.lastIndex = start;
    const end = NOT_BASE64.exec(source)?.index ?? source.length;
    if (end - start < MIN_PAYLOAD_LENGTH) continue;
    detached += `${source.slice(cursor, start)}paseoEmbeddedImage${payloads.length}End`;
    payloads.push(source.slice(start, end));
    cursor = end;
  }
  if (payloads.length === 0) return { source, restore: (text) => text };
  return {
    source: detached + source.slice(cursor),
    restore: (text) =>
      text.replace(TOKEN, (token, index: string) => payloads[Number(index)] ?? token),
  };
}

// Multiples of four, so both slices decode on their own.
const HEAD_LENGTH = 4096;
const TAIL_LENGTH = 64;

/**
 * Size of a base64 `data:` image, read from its first and last bytes. Null when those don't settle
 * it, so the caller can ask the platform decoder.
 */
export function readEmbeddedImageDimensions(uri: string): RasterImageDimensions | null {
  const prefix = /^data:image\/[\w.+-]+;base64,/i.exec(uri.slice(0, 100))?.[0];
  if (!prefix) return null;
  const length = uri.length - prefix.length;
  if (length % 4 !== 0) return null;
  const ends =
    length <= HEAD_LENGTH + TAIL_LENGTH
      ? [uri.slice(prefix.length)]
      : [uri.slice(prefix.length, prefix.length + HEAD_LENGTH), uri.slice(-TAIL_LENGTH)];
  try {
    const binary = ends.map((part) => atob(part)).join("");
    return parseRasterImageDimensions(
      Uint8Array.from(binary, (character) => character.charCodeAt(0)),
    );
  } catch {
    return null;
  }
}
