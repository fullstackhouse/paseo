import { describe, expect, it } from "vitest";
import { chartPaths, historySeries, nearestPoint, type ChartFrame } from "./history-model";

const frame: ChartFrame = { width: 100, height: 50, start: 0, end: 100, gapMs: 20 };

describe("historySeries", () => {
  it("reads CPU as is, memory and disks as a share of their total", () => {
    const history = {
      intervalMs: 10,
      memoryTotalBytes: 200,
      points: [
        {
          at: 1,
          cpuPercent: 40,
          memoryUsedBytes: 50,
          disks: [{ path: "/", totalBytes: 100, freeBytes: 75 }],
        },
        { at: 2, memoryUsedBytes: 100 },
      ],
    };
    expect(historySeries(history, { kind: "cpu" })).toEqual([
      { at: 1, value: 40 },
      { at: 2, value: undefined },
    ]);
    expect(historySeries(history, { kind: "memory" })).toEqual([
      { at: 1, value: 25 },
      { at: 2, value: 50 },
    ]);
    expect(historySeries(history, { kind: "disk", path: "/" })).toEqual([
      { at: 1, value: 25 },
      { at: 2, value: undefined },
    ]);
  });
});

describe("chartPaths", () => {
  it("draws a line and the area under it", () => {
    const paths = chartPaths(
      [
        { at: 0, value: 0 },
        { at: 10, value: 100 },
      ],
      frame,
    );
    expect(paths.line).toBe("M0 50 L10 0");
    expect(paths.area).toBe("M0 50 L0 50 L10 0 L10 50 Z");
  });

  it("breaks the line at a missing reading and at a long gap", () => {
    const paths = chartPaths(
      [
        { at: 0, value: 50 },
        { at: 10, value: 50 },
        { at: 20, value: undefined },
        { at: 30, value: 50 },
        { at: 40, value: 50 },
        { at: 90, value: 50 },
        { at: 100, value: 50 },
      ],
      frame,
    );
    expect(paths.line).toBe("M0 25 L10 25 M30 25 L40 25 M90 25 L100 25");
  });

  it("skips readings outside the window", () => {
    const paths = chartPaths(
      [
        { at: -10, value: 10 },
        { at: 0, value: 50 },
        { at: 10, value: 50 },
      ],
      frame,
    );
    expect(paths.line).toBe("M0 25 L10 25");
  });
});

describe("nearestPoint", () => {
  it("picks the closest reading with a value", () => {
    const points = [
      { at: 0, value: 10 },
      { at: 10, value: undefined },
      { at: 20, value: 30 },
    ];
    expect(nearestPoint(points, 11)).toEqual({ at: 20, value: 30 });
    expect(nearestPoint([], 5)).toBeUndefined();
  });
});
