import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  collectDescendants,
  matchWorkspace,
  parseCpuTime,
  parseLsofCwdOutput,
  parseProcStatCpuSeconds,
  parsePsOutput,
  parseVmStatUsedBytes,
} from "./parse.js";

describe("parseCpuTime", () => {
  it("reads macOS mm:ss.cc", () => {
    expect(parseCpuTime("1:02.50")).toBe(62.5);
  });

  it("reads Linux hh:mm:ss and dd-hh:mm:ss", () => {
    expect(parseCpuTime("01:00:05")).toBe(3605);
    expect(parseCpuTime("2-00:00:01")).toBe(172_801);
  });

  it("rejects garbage", () => {
    expect(parseCpuTime("abc")).toBeUndefined();
  });
});

describe("parsePsOutput", () => {
  it("parses rows and converts rss from KiB", () => {
    expect(parsePsOutput("  10     1   2048   0:01.00\n  11    10    100 00:00:02\n")).toEqual([
      { pid: 10, ppid: 1, rssBytes: 2048 * 1024, cpuSeconds: 1 },
      { pid: 11, ppid: 10, rssBytes: 100 * 1024, cpuSeconds: 2 },
    ]);
  });
});

describe("parseProcStatCpuSeconds", () => {
  it("sums utime and stime ticks, skipping a command name with spaces", () => {
    const stat = "42 (my (odd) cmd) R 1 42 42 0 -1 4194304 100 0 0 0 250 50 0 0 20 0 1 0 1 2 3";
    expect(parseProcStatCpuSeconds(stat)).toBe(3);
  });
});

describe("parseLsofCwdOutput", () => {
  it("pairs pids with their cwd", () => {
    const output = "p10\nfcwd\nn/work/a\np11\nfcwd\nn/work/b\n";
    expect([...parseLsofCwdOutput(output)]).toEqual([
      [10, "/work/a"],
      [11, "/work/b"],
    ]);
  });
});

describe("parseVmStatUsedBytes", () => {
  it("counts app memory, wired and compressed like Activity Monitor", () => {
    const output = [
      "Mach Virtual Memory Statistics: (page size of 16384 bytes)",
      "Pages free:                                  2901870.",
      "Pages wired down:                             100.",
      "Pages purgeable:                               50.",
      "Anonymous pages:                             1000.",
      "Pages occupied by compressor:                   10.",
    ].join("\n");
    expect(parseVmStatUsedBytes(output)).toBe((950 + 100 + 10) * 16384);
  });

  it("returns undefined when a field is missing", () => {
    expect(parseVmStatUsedBytes("(page size of 4096 bytes)\nPages free: 1.")).toBeUndefined();
  });
});

describe("collectDescendants", () => {
  it("walks the tree from the roots only", () => {
    const rows = [
      { pid: 1, ppid: 0, rssBytes: 0, cpuSeconds: 0 },
      { pid: 2, ppid: 1, rssBytes: 0, cpuSeconds: 0 },
      { pid: 3, ppid: 2, rssBytes: 0, cpuSeconds: 0 },
      { pid: 4, ppid: 9, rssBytes: 0, cpuSeconds: 0 },
    ];
    expect([...collectDescendants(rows, [2])].sort()).toEqual([2, 3]);
  });
});

describe("matchWorkspace", () => {
  const root = path.join(path.sep, "src", "repo");
  const paths = [
    { workspaceId: "repo", path: root },
    { workspaceId: "sub", path: path.join(root, "packages", "app") },
  ];

  it("picks the longest matching path", () => {
    expect(matchWorkspace(path.join(root, "packages", "app", "src"), paths)).toBe("sub");
    expect(matchWorkspace(root, paths)).toBe("repo");
  });

  it("does not match a sibling that shares a prefix", () => {
    expect(matchWorkspace(`${root}-other`, paths)).toBeNull();
  });
});
