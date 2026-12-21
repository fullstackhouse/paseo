import type { ParsedDiffFile } from "@getpaseo/protocol/messages";
import { useCallback, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { tokenizeToLines } from "@/utils/highlight-cache";
import {
  CONTEXT_EXPANSION_STEP,
  canExpandFileContext,
  expandFileContext,
  hunkExpander,
  sourceMatchesDiff,
  splitSourceLines,
  type ExpanderLabel,
  type FileContextSource,
  type GapReveals,
} from "./context-expansion";

type SourceState =
  | { status: "loading" }
  | { status: "ready"; source: FileContextSource }
  | { status: "unavailable" };

interface ExpandedFileEntry {
  reveals: GapReveals | undefined;
  source: FileContextSource | null;
  label: ExpanderLabel;
  result: ParsedDiffFile;
}

const fileKeys = new WeakMap<ParsedDiffFile, string>();

/**
 * Identifies one version of a file's diff, so revealed lines survive a diff refresh that leaves
 * the file alone and reset once its hunks change.
 */
function fileVersionKey(file: ParsedDiffFile): string {
  const cached = fileKeys.get(file);
  if (cached) return cached;
  let hash = 2166136261;
  for (const hunk of file.hunks) {
    for (const line of hunk.lines) {
      for (let index = 0; index < line.content.length; index += 1) {
        hash = Math.imul(hash ^ line.content.charCodeAt(index), 16777619);
      }
      hash = Math.imul(hash ^ 10, 16777619);
    }
  }
  const ranges = file.hunks
    .map((hunk) => `${hunk.oldStart},${hunk.oldCount},${hunk.newStart},${hunk.newCount}`)
    .join(";");
  const key = `${file.path}\u0000${ranges}\u0000${(hash >>> 0).toString(36)}`;
  fileKeys.set(file, key);
  return key;
}

/**
 * Lets a reader reveal the unchanged lines a diff hides between hunks, read from the file on disk.
 * Without `loadFileContent` the files pass through untouched.
 */
export function useContextExpansion(
  files: ParsedDiffFile[],
  loadFileContent: ((path: string) => Promise<string>) | undefined,
): {
  files: ParsedDiffFile[];
  expandHunk: ((path: string, hunkIndex: number) => void) | undefined;
} {
  const { t } = useTranslation();
  const [reveals, setReveals] = useState<ReadonlyMap<string, GapReveals>>(() => new Map());
  const [sources, setSources] = useState<ReadonlyMap<string, SourceState>>(() => new Map());
  const sourcesRef = useRef(sources);
  sourcesRef.current = sources;
  const cacheRef = useRef(new WeakMap<ParsedDiffFile, ExpandedFileEntry>());

  const label = useCallback<ExpanderLabel>(
    ({ hidden, direction, step }) => {
      if (hidden === null) return t("workspace.git.diff.expandContext.more");
      if (hidden <= step) return t("workspace.git.diff.expandContext.all", { count: hidden });
      return direction === "up"
        ? t("workspace.git.diff.expandContext.up", { step, count: hidden })
        : t("workspace.git.diff.expandContext.down", { step, count: hidden });
    },
    [t],
  );

  const displayedFiles = useMemo(() => {
    if (!loadFileContent) return files;
    return files.map((file) => {
      if (!canExpandFileContext(file)) return file;
      const key = fileVersionKey(file);
      const sourceState = sources.get(key);
      if (sourceState?.status === "unavailable") return file;
      const source = sourceState?.status === "ready" ? sourceState.source : null;
      const fileReveals = reveals.get(key);
      const cached = cacheRef.current.get(file);
      if (
        cached &&
        cached.reveals === fileReveals &&
        cached.source === source &&
        cached.label === label
      ) {
        return cached.result;
      }
      const result = expandFileContext({ file, source, reveals: fileReveals ?? [], label });
      cacheRef.current.set(file, { reveals: fileReveals, source, label, result });
      return result;
    });
  }, [files, label, loadFileContent, reveals, sources]);

  const filesRef = useRef(files);
  filesRef.current = files;
  const displayedFilesRef = useRef(displayedFiles);
  displayedFilesRef.current = displayedFiles;

  const expandHunk = useCallback(
    (path: string, hunkIndex: number) => {
      if (!loadFileContent) return;
      const original = filesRef.current.find((file) => file.path === path);
      const shown = displayedFilesRef.current.find((file) => file.path === path);
      const expander = hunkExpander(shown?.hunks[hunkIndex]);
      if (!original || !expander) return;
      const key = fileVersionKey(original);
      const reveal = () =>
        setReveals((previous) => {
          const current = previous.get(key) ?? [];
          const next = Array.from(
            { length: original.hunks.length + 1 },
            (_, index) => current[index] ?? 0,
          );
          next[expander.gapIndex] = next[expander.gapIndex]! + CONTEXT_EXPANSION_STEP;
          return new Map(previous).set(key, next);
        });
      const sourceState = sourcesRef.current.get(key);
      if (sourceState?.status === "ready") {
        reveal();
        return;
      }
      if (sourceState) return;
      const settle = (state: SourceState) =>
        setSources((previous) => new Map(previous).set(key, state));
      settle({ status: "loading" });
      const load = async () => {
        try {
          const content = await loadFileContent(path);
          const lines = splitSourceLines(content);
          if (!sourceMatchesDiff(original, lines)) {
            settle({ status: "unavailable" });
            return;
          }
          settle({ status: "ready", source: { lines, tokens: tokenizeToLines(content, path) } });
          reveal();
        } catch {
          // A failed read (a disconnect, a timeout) is not a verdict on the file: forget it so the
          // next click tries again. The caller reports the error.
          setSources((previous) => {
            const next = new Map(previous);
            next.delete(key);
            return next;
          });
        }
      };
      void load();
    },
    [loadFileContent],
  );

  return { files: displayedFiles, expandHunk: loadFileContent ? expandHunk : undefined };
}
