import type { PluginWorkspaceMilestone, PluginWorkspaceStatus } from "@getpaseo/plugin/client";

/** One stretch of the progress bar; `weight` is how much of its width it takes. */
export interface PlanSegment {
  state: PluginWorkspaceMilestone["state"];
  weight: number;
}

export type PlanNow =
  | { kind: "text"; text: string; due: string | null }
  /** Nothing is current and nothing is left. */
  | { kind: "finished" };

/** A job in time order: how far it is, what was finished last, what happens now, what comes next. */
export interface WorkspacePlan {
  /** Null until the agent lists milestones; `total` is null for work without an end. */
  count: { done: number; total: number | null; was: number | null } | null;
  segments: PlanSegment[];
  /** The last finished ones, oldest first, and how many came before them. */
  done: { titles: string[]; earlier: number };
  now: PlanNow | null;
  left: { titles: string[]; more: number };
}

/** More segments than this can't be told apart, so the bar shows three stretches instead. */
const MAX_SEGMENTS = 20;

/** The plan behind a status, with at most `visible` finished and `visible` remaining results named. */
export function derivePlan(status: PluginWorkspaceStatus, visible: number): WorkspacePlan {
  const progress = status.progress;
  if (!progress) return planFromCard(status, visible);
  const of = (state: PluginWorkspaceMilestone["state"]) =>
    progress.milestones.filter((milestone) => milestone.state === state);
  const done = of("done").slice(-visible);
  const current = of("current");
  const left = of("left");
  const total = progress.total ?? null;
  return {
    count: { done: progress.done, total, was: progress.was ?? null },
    segments: planSegments(progress.done, current.length, left.length, total === null),
    done: { titles: done.map(title), earlier: Math.max(0, progress.done - done.length) },
    now: nowFrom(current, left.length, status),
    left: {
      titles: left.slice(0, visible).map(title),
      more: Math.max(0, left.length - visible),
    },
  };
}

const title = (milestone: PluginWorkspaceMilestone) => milestone.title;

function nowFrom(
  current: readonly PluginWorkspaceMilestone[],
  left: number,
  status: PluginWorkspaceStatus,
): PlanNow | null {
  if (current.length > 0) {
    const dates = current.flatMap((milestone) => milestone.due ?? []).sort();
    return { kind: "text", text: current.map(title).join(" · "), due: dates[0] ?? null };
  }
  if (left === 0 && status.progress?.total !== undefined) return { kind: "finished" };
  return status.now ? { kind: "text", text: status.now, due: null } : null;
}

/** Without milestones, the card's own lists still say what was done, happens now and is left. */
function planFromCard(status: PluginWorkspaceStatus, visible: number): WorkspacePlan {
  const done = status.done ?? [];
  const next = status.next ?? [];
  let now: PlanNow | null = null;
  if (status.now) now = { kind: "text", text: status.now, due: null };
  else if (status.state === "done" && next.length === 0) now = { kind: "finished" };
  return {
    count: null,
    segments: [],
    done: { titles: done.slice(-visible), earlier: Math.max(0, done.length - visible) },
    now,
    left: { titles: next.slice(0, visible), more: Math.max(0, next.length - visible) },
  };
}

function planSegments(
  done: number,
  current: number,
  left: number,
  openEnded: boolean,
): PlanSegment[] {
  if (openEnded) {
    // No total to be a share of: what is finished fills the bar, up to what happens now.
    return [
      ...(done > 0 ? [{ state: "done" as const, weight: 6 }] : []),
      ...(current > 0 ? [{ state: "current" as const, weight: 1 }] : []),
    ];
  }
  const stretches = [
    { state: "done" as const, weight: done },
    { state: "current" as const, weight: current },
    { state: "left" as const, weight: left },
  ].filter((segment) => segment.weight > 0);
  if (done + current + left > MAX_SEGMENTS) return stretches;
  return stretches.flatMap(({ state, weight }) =>
    Array.from({ length: weight }, () => ({ state, weight: 1 })),
  );
}

export interface DueLabel {
  label: string;
  overdue: boolean;
}

/** "Jan 2", and whether that day has passed where the human is. Null for a malformed date. */
export function describeDue(due: string, now: Date = new Date()): DueLabel | null {
  const [year, month, day] = due.split("-").map(Number);
  if (!year || !month || !day) return null;
  const date = new Date(year, month - 1, day);
  if (Number.isNaN(date.getTime())) return null;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return { label: formatDay(date), overdue: date < today };
}

export function formatDay(date: Date): string {
  return `${date.toLocaleDateString("en-US", { month: "short" })} ${date.getDate()}`;
}
