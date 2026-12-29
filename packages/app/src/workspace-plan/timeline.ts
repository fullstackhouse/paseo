import type {
  PluginStatusHistory,
  PluginStatusTimelineEvent,
  PluginWorkspaceMilestone,
  PluginWorkspaceProgress,
} from "@getpaseo/plugin/client";

/** A milestone as a timeline row shows it. */
type MilestoneRow = Pick<PluginWorkspaceMilestone, "title" | "ref">;

export type TimelineRow = { key: string } & (
  | { kind: "missing" }
  /** `first`: the goal the job started with; false when earlier updates weren't recorded. */
  | { kind: "start"; at: number; goal: string | null; first: boolean }
  | { kind: "goal"; at: number; goal: string; latest: boolean }
  /** `at` is null for one already done when the agent first listed it. */
  | ({ kind: "done"; at: number | null } & MilestoneRow)
  | ({ kind: "reopened"; at: number } & MilestoneRow)
  | ({ kind: "dropped"; at: number } & MilestoneRow)
  | { kind: "added"; at: number; count: number }
  /** Finished ones folded away. */
  | { kind: "fold"; count: number }
  | ({ kind: "current"; due: string | null } & MilestoneRow)
  | ({ kind: "left"; due: string | null } & MilestoneRow)
);

/** More finished milestones than this fold, oldest first. */
export const VISIBLE_FINISHED = 10;

/** The job from start to finish: what happened, then what happens now, then what is left. */
export function timelineRows(
  history: Pick<PluginStatusHistory, "timeline" | "earlierMissing">,
  progress: PluginWorkspaceProgress | null,
  showAll: boolean,
): TimelineRow[] {
  const past = history.timeline.flatMap((event, index) =>
    eventRows(event, String(index), {
      complete: history.earlierMissing !== true,
      latestGoal:
        history.timeline.findLastIndex((candidate) => candidate.kind === "goal") === index,
    }),
  );
  const rows = showAll ? past : foldFinished(past);
  if (history.earlierMissing) rows.unshift({ key: "missing", kind: "missing" });
  for (const milestone of progress?.milestones ?? []) {
    if (milestone.state === "done") continue;
    // Work without an end has no list of what is left beyond what is current.
    if (milestone.state === "left" && progress?.total === undefined) continue;
    rows.push({
      key: `plan-${milestone.id}`,
      kind: milestone.state,
      due: milestone.due ?? null,
      ...named(milestone),
    });
  }
  return rows;
}

function named({ title, ref }: PluginWorkspaceMilestone): MilestoneRow {
  return ref ? { title, ref } : { title };
}

function eventRows(
  event: PluginStatusTimelineEvent,
  key: string,
  { complete, latestGoal }: { complete: boolean; latestGoal: boolean },
): TimelineRow[] {
  const { at } = event;
  switch (event.kind) {
    case "start":
      return [{ key, kind: "start", at, goal: event.goal ?? null, first: complete }];
    case "goal":
      return [{ key, kind: "goal", at, goal: event.goal, latest: latestGoal }];
    case "finished":
      return [{ key, kind: "done", at: event.earlier ? null : at, ...named(event.milestone) }];
    case "reopened":
      return [{ key, kind: "reopened", at, ...named(event.milestone) }];
    case "added":
      return [{ key, kind: "added", at, count: event.milestones.length }];
    case "dropped":
      return event.milestones.map((milestone) => ({
        key: `${key}-${milestone.id}`,
        kind: "dropped",
        at,
        ...named(milestone),
      }));
    default:
      // A newer plugin may send kinds this app doesn't know.
      return [];
  }
}

function foldFinished(rows: readonly TimelineRow[]): TimelineRow[] {
  const finished = rows.filter((row) => row.kind === "done");
  const count = finished.length - VISIBLE_FINISHED;
  if (count <= 0) return [...rows];
  const folded = new Set<TimelineRow>(finished.slice(0, count));
  return rows.flatMap((row): TimelineRow[] => {
    if (!folded.has(row)) return [row];
    return row === finished[0] ? [{ key: "fold", kind: "fold", count }] : [];
  });
}
