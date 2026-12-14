import path from "node:path";

// FSH: shell.openPath runs anything the OS treats as a program, and agents write the file links that
// reach Open in default app, so only types that open in a viewer or editor are allowed.
const VIEWABLE_EXTENSIONS = new Set([
  // Web pages and documents
  ".html",
  ".htm",
  ".pdf",
  ".md",
  ".markdown",
  ".txt",
  ".log",
  ".rtf",
  ".docx",
  ".xlsx",
  ".pptx",
  ".odt",
  ".ods",
  ".odp",
  // Data
  ".csv",
  ".tsv",
  ".json",
  ".jsonl",
  ".xml",
  ".yaml",
  ".yml",
  ".toml",
  // Images
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".svg",
  ".bmp",
  ".ico",
  ".tif",
  ".tiff",
  ".heic",
  ".avif",
  // Audio and video
  ".mp3",
  ".wav",
  ".m4a",
  ".aac",
  ".ogg",
  ".flac",
  ".mp4",
  ".mov",
  ".m4v",
  ".webm",
  ".mkv",
]);

// Folders open in the file manager, except macOS bundles, which launch as apps or installers.
const BUNDLE_EXTENSIONS = new Set([
  ".app",
  ".action",
  ".appex",
  ".bundle",
  ".framework",
  ".kext",
  ".mpkg",
  ".pkg",
  ".plugin",
  ".prefpane",
  ".saver",
  ".scptd",
  ".workflow",
  ".xpc",
]);

function extensionOf(targetPath: string): string {
  return path.extname(targetPath.replace(/[\\/]+$/, "")).toLowerCase();
}

/** Judge the symlink-resolved path: a link named notes.md can point at a script. */
export function canOpenInDefaultApp(realPath: string, isDirectory: boolean): boolean {
  const extension = extensionOf(realPath);
  if (isDirectory) return !BUNDLE_EXTENSIONS.has(extension);
  return VIEWABLE_EXTENSIONS.has(extension);
}
