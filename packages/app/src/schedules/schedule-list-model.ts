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
 * The row's Last run. A run waiting on you wins over any other outcome, failures included, the
 * newest one naming it; when every waiting run is a failure, the row reads Failed and opens the
 * newest one's run. Without one, the newest run says how it ended.
 */
export function deriveScheduleLastRun(
  schedule: Pick<ScheduleSummary, "attentionRuns" | "lastRun" | "lastRunAt">,
): ScheduleLastRun {
  const waiting = (schedule.attentionRuns ?? [])
    .filter(isScheduleRunAwaitingAttention)
    .sort((left, right) => left.startedAt.localeCompare(right.startedAt));
  const needsYou = waiting.filter((run) => run.attention?.reason !== "failed");
  const newestNeedingYou = needsYou.at(-1);
  if (newestNeedingYou) {
    const target: ScheduleLastRunTarget = newestNeedingYou.agentId
      ? {
          kind: "agent",
          agentId: newestNeedingYou.agentId,
          workspaceId: newestNeedingYou.workspaceId ?? null,
        }
      : { kind: "run", runId: newestNeedingYou.id };
    return { kind: "needs-you", count: needsYou.length, target };
  }
  const newestFailed = waiting.at(-1);
  if (newestFailed) {
    return {
      kind: "failed",
      count: waiting.length,
      reason: trimToNull(newestFailed.attention?.message) ?? trimToNull(newestFailed.error),
      startedAt: newestFailed.startedAt,
      target: { kind: "run", runId: newestFailed.id },
    };
  }

  const { lastRun } = schedule;
  // COMPAT(scheduleDescription): FSH-only, added after v0.21.2, remove gate after 2027-06-16.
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
  /** The folder, shown when it is not its group's project folder. Set by grouping. */
  folder: string | null;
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
    folder: null,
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
 * The group's project folder: the project root most of its rows run in, the shortest on a tie.
 * Null when no row runs in a project root.
 */
function groupProjectFolder(rows: readonly ScheduleListRow[]): string | null {
  const counts = new Map<string, number>();
  for (const row of rows) {
    if (row.project.isProjectRoot && row.project.path) {
      counts.set(row.project.path, (counts.get(row.project.path) ?? 0) + 1);
    }
  }
  const [best] = [...counts].sort(
    ([leftPath, leftCount], [rightPath, rightCount]) =>
      rightCount - leftCount ||
      leftPath.length - rightPath.length ||
      leftPath.localeCompare(rightPath),
  );
  return best?.[0] ?? null;
}

/** A row outside its group's project folder shows its folder, so same-named folders stay apart. */
function withFolders(rows: ScheduleListRow[]): ScheduleListRow[] {
  const projectFolder = groupProjectFolder(rows);
  return rows.map((row) => {
    const path = row.project.path;
    return { ...row, folder: path && path !== projectFolder ? path : null };
  });
}

/**
 * The rows that match `query`, grouped by project name: folders of one name share a group. Groups
 * sort A–Z with No project last; a group with no match is left out. Folders are decided over the
 * whole group, so a search doesn't change which rows show one.
 */
export function groupScheduleRows(
  rows: readonly ScheduleListRow[],
  query: string,
): ScheduleListGroup[] {
  const byName = new Map<string, ScheduleListGroup>();
  for (const row of rows) {
    const key = row.project.name ?? NO_PROJECT_KEY;
    const group = byName.get(key);
    if (group) {
      group.rows.push(row);
    } else {
      byName.set(key, { key, name: row.project.name, rows: [row] });
    }
  }
  const groups: ScheduleListGroup[] = [];
  for (const group of byName.values()) {
    const matching = withFolders(group.rows).filter((row) => matchesScheduleSearch(row, query));
    if (matching.length > 0) {
      groups.push({ ...group, rows: matching.sort(compareRows) });
    }
  }
  return groups.sort(compareGroups);
}
