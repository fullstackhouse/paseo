import type { ParsedDiffFile } from "@getpaseo/protocol/messages";
import { describe, expect, it } from "vitest";
import {
  contextGapSizes,
  expandFileContext,
  hunkExpander,
  sourceMatchesDiff,
  splitSourceLines,
  type FileContextSource,
} from "./context-expansion";

// 60 lines on the new side; line 10 and line 40 changed.
const CHANGED_LINES = new Map([
  [10, "ten changed"],
  [40, "forty changed"],
]);
const SOURCE_LINES = Array.from(
  { length: 60 },
  (_, index) => CHANGED_LINES.get(index + 1) ?? `line ${index + 1}`,
);
const SOURCE: FileContextSource = { lines: SOURCE_LINES, tokens: null };

function context(line: number) {
  return { type: "context" as const, content: `line ${line}` };
}

function makeFile(): ParsedDiffFile {
  return {
    path: "src/example.ts",
    isNew: false,
    isDeleted: false,
    additions: 2,
    deletions: 2,
    hunks: [
      {
        oldStart: 7,
        oldCount: 7,
        newStart: 7,
        newCount: 7,
        lines: [
          { type: "header", content: "@@ -7,7 +7,7 @@ function one" },
          context(7),
          context(8),
          context(9),
          { type: "remove", content: "ten" },
          { type: "add", content: "ten changed" },
          context(11),
          context(12),
          context(13),
        ],
      },
      {
        oldStart: 37,
        oldCount: 7,
        newStart: 37,
        newCount: 7,
        lines: [
          { type: "header", content: "@@ -37,7 +37,7 @@ function two" },
          context(37),
          context(38),
          context(39),
          { type: "remove", content: "forty" },
          { type: "add", content: "forty changed" },
          context(41),
          context(42),
          context(43),
        ],
      },
    ],
  };
}

const label = ({ hidden, direction }: { hidden: number | null; direction: string }) =>
  `${direction}:${hidden ?? "?"}`;

function headers(file: ParsedDiffFile) {
  return file.hunks.map((hunk) => ({
    header: hunk.lines[0]?.content,
    expander: hunkExpander(hunk)?.label ?? null,
  }));
}

describe("context expansion", () => {
  it("measures the hidden lines between, above and below the hunks", () => {
    expect(contextGapSizes(makeFile(), null)).toEqual([6, 23, null]);
    expect(contextGapSizes(makeFile(), 60)).toEqual([6, 23, 17]);
  });

  it("offers every gap before the file is loaded, the last one with an unknown size", () => {
    const file = expandFileContext({ file: makeFile(), source: null, reveals: [], label });
    expect(headers(file)).toEqual([
      { header: "@@ -7,7 +7,7 @@ function one", expander: "up:6" },
      { header: "@@ -37,7 +37,7 @@ function two", expander: "up:23" },
      { header: "", expander: "down:?" },
    ]);
  });

  it("offers nothing below a last hunk that git cut short at the end of the file", () => {
    const file = makeFile();
    const last = file.hunks[1]!;
    // A change on the file's last line: git has no context left to put after it.
    file.hunks[1] = { ...last, oldCount: 4, newCount: 4, lines: last.lines.slice(0, 6) };
    expect(contextGapSizes(file, null)).toEqual([6, 23, 0]);
    const expanded = expandFileContext({ file, source: null, reveals: [], label });
    expect(headers(expanded).map((hunk) => hunk.expander)).toEqual(["up:6", "up:23"]);
  });

  it("reveals lines above a hunk and renumbers its header", () => {
    const file = expandFileContext({ file: makeFile(), source: SOURCE, reveals: [0, 20], label });
    expect(headers(file)[1]).toEqual({
      header: "@@ -17,27 +17,27 @@ function two",
      expander: "up:3",
    });
    expect(file.hunks[1]!.lines[1]).toEqual(context(17));
  });

  it("merges a hunk into the one above once its gap is fully revealed", () => {
    const file = expandFileContext({ file: makeFile(), source: SOURCE, reveals: [6, 40], label });
    expect(headers(file)).toEqual([
      { header: "@@ -1,43 +1,43 @@ function one", expander: null },
      { header: "", expander: "down:17" },
    ]);
    const lines = file.hunks[0]!.lines;
    expect(lines.filter((line) => line.type === "context")).toHaveLength(41);
    expect(lines[1]).toEqual(context(1));
  });

  it("reveals lines below the last hunk and drops the trailing expander at the end of file", () => {
    const partial = expandFileContext({
      file: makeFile(),
      source: SOURCE,
      reveals: [0, 0, 10],
      label,
    });
    expect(headers(partial).at(-1)).toEqual({ header: "", expander: "down:7" });
    expect(partial.hunks[1]!.lines.at(-1)).toEqual(context(53));

    const full = expandFileContext({
      file: makeFile(),
      source: SOURCE,
      reveals: [0, 0, 100],
      label,
    });
    expect(full.hunks).toHaveLength(2);
    expect(full.hunks[1]!.lines.at(-1)).toEqual(context(60));
    expect(full.hunks[1]!.lines[0]!.content).toBe("@@ -37,24 +37,24 @@ function two");
  });

  it("accepts the file only when it is the diff's new side", () => {
    expect(sourceMatchesDiff(makeFile(), SOURCE_LINES)).toBe(true);
    const edited = SOURCE_LINES.map((line, index) => (index === 40 ? "edited since" : line));
    expect(sourceMatchesDiff(makeFile(), edited)).toBe(false);
  });

  it("splits CRLF content and ignores the final newline", () => {
    expect(splitSourceLines("a\r\nb\r\n")).toEqual(["a", "b"]);
  });
});
