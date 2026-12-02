import type { HostResourceHistory } from "@getpaseo/protocol/messages";
import { sharePercent } from "./model";

export const HISTORY_WINDOW_MS = 60 * 60 * 1000;

export interface HistoryPoint {
  at: number;
  /** 0-100, or undefined where the daemon could not read it. */
  value: number | undefined;
}

export type HistoryMetric = { kind: "cpu" } | { kind: "memory" } | { kind: "disk"; path: string };

export function historySeries(history: HostResourceHistory, metric: HistoryMetric): HistoryPoint[] {
  return history.points.map((point) => ({
    at: point.at,
    value: pointValue(point, metric, history.memoryTotalBytes),
  }));
}

function pointValue(
  point: HostResourceHistory["points"][number],
  metric: HistoryMetric,
  memoryTotalBytes: number,
): number | undefined {
  if (metric.kind === "cpu") return point.cpuPercent;
  if (metric.kind === "memory") return sharePercent(point.memoryUsedBytes, memoryTotalBytes);
  const disk = point.disks?.find((entry) => entry.path === metric.path);
  return disk ? sharePercent(disk.totalBytes - disk.freeBytes, disk.totalBytes) : undefined;
}

export interface ChartFrame {
  width: number;
  height: number;
  start: number;
  end: number;
  /** Readings further apart than this are not joined: the daemon was down or asleep. */
  gapMs: number;
}

export function chartX(at: number, frame: ChartFrame): number {
  const span = frame.end - frame.start;
  if (span <= 0) return frame.width;
  return ((at - frame.start) / span) * frame.width;
}

export function chartY(value: number, frame: ChartFrame): number {
  const clamped = Math.min(100, Math.max(0, value));
  return frame.height - (clamped / 100) * frame.height;
}

/**
 * SVG paths for a 0-100 series: the line, and the area under it. A missing reading or a gap
 * longer than `gapMs` starts a new segment, so the chart never draws across time it has no data
 * for.
 */
export function chartPaths(
  points: readonly HistoryPoint[],
  frame: ChartFrame,
): { line: string; area: string } {
  const segments: Array<Array<{ x: number; y: number }>> = [];
  let current: Array<{ x: number; y: number }> = [];
  let previousAt: number | null = null;
  for (const point of points) {
    if (point.at < frame.start || point.at > frame.end) continue;
    const broken =
      point.value === undefined || (previousAt !== null && point.at - previousAt > frame.gapMs);
    if (broken && current.length > 0) {
      segments.push(current);
      current = [];
    }
    previousAt = point.at;
    if (point.value === undefined) continue;
    current.push({ x: chartX(point.at, frame), y: chartY(point.value, frame) });
  }
  if (current.length > 0) segments.push(current);

  const drawn = segments.filter((segment) => segment.length > 1);
  const line = drawn
    .map((segment) =>
      segment.map((p, i) => `${i === 0 ? "M" : "L"}${round(p.x)} ${round(p.y)}`).join(" "),
    )
    .join(" ");
  const area = drawn
    .map((segment) => {
      const first = segment[0];
      const last = segment[segment.length - 1];
      const top = segment.map((p) => `L${round(p.x)} ${round(p.y)}`).join(" ");
      return `M${round(first.x)} ${frame.height} ${top} L${round(last.x)} ${frame.height} Z`;
    })
    .join(" ");
  return { line, area };
}

/** The reading closest in time to `at` that has a value. */
export function nearestPoint(
  points: readonly HistoryPoint[],
  at: number,
): HistoryPoint | undefined {
  let best: HistoryPoint | undefined;
  for (const point of points) {
    if (point.value === undefined) continue;
    if (!best || Math.abs(point.at - at) < Math.abs(best.at - at)) best = point;
  }
  return best;
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}
