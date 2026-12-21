import type { ParsedDiffFile } from "@getpaseo/protocol/messages";
import type { DiffExpanderIcon } from "./types";

type DiffHunk = ParsedDiffFile["hunks"][number];
type DiffLine = DiffHunk["lines"][number];
type DiffToken = NonNullable<DiffLine["tokens"]>[number];

/** Lines one click on a hunk header reveals, as on GitHub. */
export const CONTEXT_EXPANSION_STEP = 20;

/** The new side of a file: the lines the hidden context is cut from. */
export interface FileContextSource {
  lines: readonly string[];
  /** Highlight tokens per line, or null when the file is too large to highlight. */
  tokens: readonly (readonly DiffToken[])[] | null;
}

/**
 * Lines revealed per gap. Index `i < hunks.length` is the gap above hunk `i`, revealed upward
 * from the hunk. Index `hunks.length` is the gap below the last hunk, revealed downward.
 */
export type GapReveals = readonly number[];

export interface HunkExpander {
  gapIndex: number;
  /** Hidden lines left in the gap; null below the last hunk until the file is loaded. */
  hidden: number | null;
  direction: "up" | "down";
  label: string;
}

export type ExpanderLabel = (input: {
  hidden: number | null;
  direction: "up" | "down";
  step: number;
}) => string;

const expanders = new WeakMap<DiffHunk, HunkExpander>();

/** The expander a hunk header carries, when the gap above (or below) it still hides lines. */
export function hunkExpander(hunk: DiffHunk | undefined): HunkExpander | null {
  return hunk ? (expanders.get(hunk) ?? null) : null;
}

/** Up or down for one more step, both when the next click reveals the whole gap. */
export function expanderIcon(expander: HunkExpander): DiffExpanderIcon {
  if (expander.hidden !== null && expander.hidden <= CONTEXT_EXPANSION_STEP) return "both";
  return expander.direction;
}

export function canExpandFileContext(file: ParsedDiffFile): boolean {
  return (
    (file.status === undefined || file.status === "ok") &&
    !file.isNew &&
    !file.isDeleted &&
    file.hunks.length > 0
  );
}

interface HunkSpan {
  oldFirst: number;
  newFirst: number;
  /** Exclusive. */
  oldEnd: number;
  /** Exclusive. */
  newEnd: number;
}

// A zero-length side names the line before the hunk, so its first line is one further.
function hunkSpan(hunk: DiffHunk): HunkSpan {
  const oldFirst = hunk.oldCount === 0 ? hunk.oldStart + 1 : hunk.oldStart;
  const newFirst = hunk.newCount === 0 ? hunk.newStart + 1 : hunk.newStart;
  return {
    oldFirst,
    newFirst,
    oldEnd: oldFirst + hunk.oldCount,
    newEnd: newFirst + hunk.newCount,
  };
}

/** Hidden lines per gap; the last entry is null while the file's length is unknown. */
export function contextGapSizes(
  file: ParsedDiffFile,
  totalLines: number | null,
): (number | null)[] {
  const spans = file.hunks.map(hunkSpan);
  const sizes: (number | null)[] = spans.map((span, index) =>
    Math.max(0, span.newFirst - (index === 0 ? 1 : spans[index - 1]!.newEnd)),
  );
  const last = spans.at(-1);
  if (!last) sizes.push(null);
  else if (totalLines !== null) sizes.push(Math.max(0, totalLines - (last.newEnd - 1)));
  else sizes.push(reachesEndOfFile(file.hunks.at(-1)!) ? 0 : null);
  return sizes;
}

/** Lines of unchanged context git puts around a change (`git diff` without `-U`). */
const GIT_DIFF_CONTEXT_LINES = 3;

/**
 * Whether a hunk already ends at the end of the file. Git closes a hunk with
 * {@link GIT_DIFF_CONTEXT_LINES} lines of context unless the file runs out first, so fewer
 * means nothing follows, and the file need not be loaded to know there is nothing below.
 */
function reachesEndOfFile(hunk: DiffHunk): boolean {
  let trailingContext = 0;
  for (let index = hunk.lines.length - 1; index >= 0; index -= 1) {
    const type = hunk.lines[index]!.type;
    if (type === "context") trailingContext += 1;
    else if (type !== "header") break;
  }
  return trailingContext < GIT_DIFF_CONTEXT_LINES;
}

export function splitSourceLines(content: string): string[] {
  const lines = content.split("\n");
  if (lines.at(-1) === "") lines.pop();
  return lines.map(stripCarriageReturn);
}

function stripCarriageReturn(line: string): string {
  return line.endsWith("\r") ? line.slice(0, -1) : line;
}

/** Whether the file on disk is the diff's new side, so its lines can fill the gaps. */
export function sourceMatchesDiff(file: ParsedDiffFile, lines: readonly string[]): boolean {
  for (const hunk of file.hunks) {
    let newLine = hunkSpan(hunk).newFirst;
    for (const line of hunk.lines) {
      if (line.type !== "add" && line.type !== "context") continue;
      if (lines[newLine - 1] !== stripCarriageReturn(line.content)) return false;
      newLine += 1;
    }
  }
  return true;
}

function contextLines(source: FileContextSource, firstNewLine: number, count: number): DiffLine[] {
  const lines: DiffLine[] = [];
  for (let offset = 0; offset < count; offset += 1) {
    const index = firstNewLine - 1 + offset;
    const tokens = source.tokens?.[index];
    lines.push({
      type: "context",
      content: source.lines[index] ?? "",
      ...(tokens ? { tokens: [...tokens] } : {}),
    });
  }
  return lines;
}

function headerSuffix(hunk: DiffHunk): string {
  const header = hunk.lines.find((line) => line.type === "header")?.content ?? "";
  return header.replace(/^@@[^@]*@@/, "");
}

function withHeader(hunk: Omit<DiffHunk, "lines">, suffix: string, body: DiffLine[]): DiffHunk {
  return {
    ...hunk,
    lines: [
      {
        type: "header",
        content: `@@ -${hunk.oldStart},${hunk.oldCount} +${hunk.newStart},${hunk.newCount} @@${suffix}`,
      },
      ...body,
    ],
  };
}

function bodyLines(hunk: DiffHunk): DiffLine[] {
  return hunk.lines.filter((line) => line.type !== "header");
}

/**
 * Returns the file with the revealed context lines merged into its hunks. Hunks whose gap closes
 * merge with the one above. Each header that still hides lines carries a `hunkExpander`.
 *
 * Without a source only the gaps above hunks are offered; the gap below the last hunk is offered
 * with an unknown size. Pass a source only after `sourceMatchesDiff` accepted it.
 */
export function expandFileContext(input: {
  file: ParsedDiffFile;
  source: FileContextSource | null;
  reveals: GapReveals;
  label: ExpanderLabel;
}): ParsedDiffFile {
  const { file, source } = input;
  const spans = file.hunks.map(hunkSpan);
  const sizes = contextGapSizes(file, source ? source.lines.length : null);
  const hunks: DiffHunk[] = [];
  const register = (hunk: DiffHunk, expander: Omit<HunkExpander, "label"> | null) => {
    if (expander && expander.hidden !== 0) {
      expanders.set(hunk, {
        ...expander,
        label: input.label({
          hidden: expander.hidden,
          direction: expander.direction,
          step: CONTEXT_EXPANSION_STEP,
        }),
      });
    }
    hunks.push(hunk);
  };
  const expanderOf = (hunk: DiffHunk | undefined) => {
    const expander = hunkExpander(hunk);
    return expander ? { ...expander } : null;
  };

  for (const [index, original] of file.hunks.entries()) {
    const span = spans[index]!;
    const size = sizes[index]!;
    const revealed = source ? clamp(input.reveals[index] ?? 0, 0, size) : 0;
    const hidden = size - revealed;
    const revealedLines = source ? contextLines(source, span.newFirst - revealed, revealed) : [];
    const previous = hunks.at(-1);
    if (hidden === 0 && previous) {
      hunks.pop();
      register(
        withHeader(
          {
            oldStart: previous.oldStart,
            newStart: previous.newStart,
            oldCount: previous.oldCount + revealed + original.oldCount,
            newCount: previous.newCount + revealed + original.newCount,
          },
          headerSuffix(previous),
          [...bodyLines(previous), ...revealedLines, ...bodyLines(original)],
        ),
        expanderOf(previous),
      );
      continue;
    }
    const expander = { gapIndex: index, hidden, direction: "up" as const };
    if (revealed === 0) {
      register({ ...original }, expander);
      continue;
    }
    register(
      withHeader(
        {
          oldStart: span.oldFirst - revealed,
          newStart: span.newFirst - revealed,
          oldCount: original.oldCount + revealed,
          newCount: original.newCount + revealed,
        },
        headerSuffix(original),
        [...revealedLines, ...bodyLines(original)],
      ),
      expander,
    );
  }

  const lastSpan = spans.at(-1);
  if (!lastSpan) return file;
  const trailingSize = sizes[file.hunks.length]!;
  const trailingRevealed =
    source && trailingSize !== null
      ? clamp(input.reveals[file.hunks.length] ?? 0, 0, trailingSize)
      : 0;
  const last = hunks.at(-1);
  if (trailingRevealed > 0 && last && source) {
    hunks.pop();
    register(
      withHeader(
        {
          oldStart: last.oldStart,
          newStart: last.newStart,
          oldCount: last.oldCount + trailingRevealed,
          newCount: last.newCount + trailingRevealed,
        },
        headerSuffix(last),
        [...bodyLines(last), ...contextLines(source, lastSpan.newEnd, trailingRevealed)],
      ),
      expanderOf(last),
    );
  }
  const trailingHidden = trailingSize === null ? null : trailingSize - trailingRevealed;
  if (trailingHidden !== 0) {
    register(
      {
        oldStart: lastSpan.oldEnd - 1 + trailingRevealed,
        oldCount: 0,
        newStart: lastSpan.newEnd - 1 + trailingRevealed,
        newCount: 0,
        lines: [{ type: "header", content: "" }],
      },
      { gapIndex: file.hunks.length, hidden: trailingHidden, direction: "down" },
    );
  }
  return { ...file, hunks };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
