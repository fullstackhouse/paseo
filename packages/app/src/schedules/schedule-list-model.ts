import {
  isScheduleRunAwaitingAttention,
  type ScheduleSummary,
} from "@getpaseo/protocol/schedule/types";
import { resolveScheduleTitle } from "@/utils/schedule-format";
import type { ScheduleProjectPlacement } from "./schedule-project-targets";
import type { ResolvedSchedule, ScheduleDerivedState } from "./schedule-derivation";
import type { AggregatedSchedule } from "./aggregated-schedules";

/** Where the row's Last run goes when pressed. */
export type ScheduleLastRunTarget =
  | { kind: "agent"; agentId: string; workspaceId: string | null }
  | { kind: "run"; runId: string };

/** The row's Last run cell. `count` is how many runs wait on you (Needs you · 3). */
export type ScheduleLastRun =
  | { kind: "needs-you"; count: number; target: ScheduleLastRunTarget }
  | {
      kind: "failed";
      count: number;
      reason: string | null;
      startedAt: string;
      target: ScheduleLastRunTarget;
    }
  | { kind: "succeeded"; startedAt: string }
  | { kind: "running" }
  /** An older host says when, not how it ended. */
  | { kind: "time"; startedAt: string }
  | { kind: "never" };

function trimToNull(value: string | null | undefined): string | null {
  return value?.trim() || null;
}

/**
 * The row's Last run. A run waiting on you wins over any other outcome, the newest one naming it;
 * without one, the newest run says how it ended.
 */
export function deriveScheduleLastRun(
  schedule: Pick<ScheduleSummary, "attentionRuns" | "lastRun" | "lastRunAt">,
): ScheduleLastRun {
  const waiting = (schedule.attentionRuns ?? [])
    .filter(isScheduleRunAwaitingAttention)
    .sort((left, right) => left.startedAt.localeCompare(right.startedAt));
  const newest = waiting.at(-1);
  if (newest) {
    const target: ScheduleLastRunTarget = newest.agentId
      ? { kind: "agent", agentId: newest.agentId, workspaceId: newest.workspaceId ?? null }
      : { kind: "run", runId: newest.id };
    if (newest.attention?.reason === "failed") {
      return {
        kind: "failed",
        count: waiting.length,
        reason: trimToNull(newest.attention.message) ?? trimToNull(newest.error),
        startedAt: newest.startedAt,
        target,
      };
    }
    return { kind: "needs-you", count: waiting.length, target };
  }

  const { lastRun } = schedule;
  if (lastRun === undefined) {
    return schedule.lastRunAt ? { kind: "time", startedAt: schedule.lastRunAt } : { kind: "never" };
  }
  if (lastRun === null) {
    return { kind: "never" };
  }
  switch (lastRun.status) {
    case "running":
      return { kind: "running" };
    case "failed":
      return {
        kind: "failed",
        count: 1,
        reason: trimToNull(lastRun.error),
        startedAt: lastRun.startedAt,
        target: { kind: "run", runId: lastRun.id },
      };
    case "succeeded":
      return { kind: "succeeded", startedAt: lastRun.startedAt };
  }
}

/** One schedule as the list draws it. */
export interface ScheduleListRow {
  key: string;
  schedule: AggregatedSchedule;
  title: string;
  description: string | null;
  state: ScheduleDerivedState;
  provider: string | null;
  project: ScheduleProjectPlacement;
  lastRun: ScheduleLastRun;
}

export function toScheduleListRow(
  schedule: AggregatedSchedule,
  resolved: ResolvedSchedule,
): ScheduleListRow {
  return {
    key: `${schedule.serverId}:${schedule.id}`,
    schedule,
    title: resolveScheduleTitle(schedule),
    description: trimToNull(schedule.description),
    state: resolved.state,
    provider: resolved.provider,
    project: resolved.project,
    lastRun: deriveScheduleLastRun(schedule),
  };
}

export interface ScheduleListGroup {
  key: string;
  /** The project's name; null groups the rows with no known folder ("No project"). */
  name: string | null;
  rows: ScheduleListRow[];
}

export const NO_PROJECT_LABEL = "No project";

const NO_PROJECT_KEY = "\u0000no-project";

/** Search covers the name, description, prompt and project, ignoring case. */
export function matchesScheduleSearch(row: ScheduleListRow, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) {
    return true;
  }
  return [row.title, row.description, row.schedule.prompt, row.project.name].some((text) =>
    text?.toLowerCase().includes(needle),
  );
}

/** Only a schedule that will run has a next run to sort by. */
function nextRunTime(row: ScheduleListRow): number | null {
  if (row.state !== "active" || !row.schedule.nextRunAt) {
    return null;
  }
  const time = Date.parse(row.schedule.nextRunAt);
  return Number.isFinite(time) ? time : null;
}

function compareText(left: string, right: string): number {
  return left.localeCompare(right, undefined, { sensitivity: "base" });
}

/** Next run soonest; rows with none (paused, agent gone, ended) last, by name. */
function compareRows(left: ScheduleListRow, right: ScheduleListRow): number {
  const leftNext = nextRunTime(left);
  const rightNext = nextRunTime(right);
  if (leftNext !== null && rightNext !== null && leftNext !== rightNext) {
    return leftNext - rightNext;
  }
  if (leftNext === null && rightNext !== null) return 1;
  if (leftNext !== null && rightNext === null) return -1;
  return compareText(left.title, right.title);
}

function compareGroups(left: ScheduleListGroup, right: ScheduleListGroup): number {
  if (left.name === null) return right.name === null ? 0 : 1;
  if (right.name === null) return -1;
  return compareText(left.name, right.name);
}

/**
 * The rows that match `query`, grouped by project name: folders of one name share a group. Groups
 * sort A–Z with No project last; a group with no match is left out.
 */
export function groupScheduleRows(
  rows: readonly ScheduleListRow[],
  query: string,
): ScheduleListGroup[] {
  const groups = new Map<string, ScheduleListGroup>();
  for (const row of rows) {
    if (!matchesScheduleSearch(row, query)) {
      continue;
    }
    const key = row.project.name ?? NO_PROJECT_KEY;
    const group = groups.get(key);
    if (group) {
      group.rows.push(row);
    } else {
      groups.set(key, { key, name: row.project.name, rows: [row] });
    }
  }
  const sorted = [...groups.values()].sort(compareGroups);
  for (const group of sorted) {
    group.rows.sort(compareRows);
  }
  return sorted;
}
