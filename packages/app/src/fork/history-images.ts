import type { FileReadResult } from "@getpaseo/client/internal/daemon-client";
import { localFileSourceToPath } from "@/attachments/utils";
import { resolveFilePreviewReadTarget } from "@/file-explorer/preview-target";

// Matches the daemon's fork: the 10 most recent images the source host materialized, 5 MB each.
const MAX_HISTORY_IMAGES = 10;
const MAX_HISTORY_IMAGE_BYTES = 5 * 1024 * 1024;
const MARKDOWN_IMAGE = /!\[(?:[^\]\\]|\\.)*\]\(((?:[^)\\]|\\.)+)\)/g;
const MATERIALIZED_IMAGE_NAME = /(?:^|[\\/])[0-9a-f]{64}\.(png|jpg|webp|gif)$/;

export interface HistoryImage {
  data: string;
  mimeType: string;
}

/** Paths of source-host images linked in a chat history, oldest first, newest kept on overflow. */
export function findHistoryImagePaths(text: string): string[] {
  const paths: string[] = [];
  for (const match of text.matchAll(MARKDOWN_IMAGE)) {
    const source = match[1]!.replace(/\\([\\)])/g, "$1");
    const path = localFileSourceToPath(source);
    if (!MATERIALIZED_IMAGE_NAME.test(path)) continue;
    const existing = paths.indexOf(path);
    if (existing >= 0) paths.splice(existing, 1);
    paths.push(path);
  }
  return paths.slice(-MAX_HISTORY_IMAGES);
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  }
  return btoa(binary);
}

/**
 * Reads the history's images from the source host so the destination gets image data, not paths
 * it can't open. An image the source can no longer read stays a link in the text.
 */
export async function readHistoryImages(input: {
  text: string;
  sourceCwd: string;
  readFile: (cwd: string, path: string, maxBytes: number) => Promise<FileReadResult>;
}): Promise<HistoryImage[]> {
  const images: HistoryImage[] = [];
  for (const path of findHistoryImagePaths(input.text)) {
    const target = resolveFilePreviewReadTarget({ path, workspaceRoot: input.sourceCwd });
    if (!target) continue;
    try {
      const file = await input.readFile(target.cwd, target.path, MAX_HISTORY_IMAGE_BYTES);
      if (file.kind !== "image" || file.bytes.byteLength > MAX_HISTORY_IMAGE_BYTES) continue;
      images.push({ data: bytesToBase64(file.bytes), mimeType: file.mime });
    } catch {
      // Temp storage is cleared by the OS; the image stays a link in the history text.
    }
  }
  return images;
}
