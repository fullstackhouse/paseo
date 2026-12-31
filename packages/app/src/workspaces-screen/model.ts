import type { PluginWorkspaceStatus } from "@getpaseo/plugin/client";
import type { SidebarStateBucket } from "@/utils/sidebar-agent-state";
import { derivePlan } from "@/workspace-plan/plan";

/** Who has to act on a workspace. The sidebar's groups, folded into four. */
export type WorkspaceGroup = "needs_you" | "moving" | "waiting" | "ready";

export const GROUP_ORDER: readonly WorkspaceGroup[] = ["needs_you", "moving", "waiting", "ready"];

export type GroupBy = "status" | "project";

/** A list says what each workspace plans; a board has a column per status and says where it stands. */
export type WorkspacesLayout = "list" | "board";

/** One thing that waits on the human. */
export interface WorkspaceMove {
  /** The same thing keeps it while others come and go. */
  key: string;
  title: string;
  /** The plugin entry it comes from, which can be answered in place. */
  entry: { pluginId: string; itemId: string; entryId: string } | null;
}

export interface WorkspaceRow {
  /** `serverId:workspaceId`. */
  key: string;
  serverId: string;
  workspaceId: string;
  name: string;
  /**
   * The project's sidebar view key, one for the same project on every host. Null, with
   * `projectName`, when the workspace belongs to no project.
   */
  projectKey: string | null;
  projectName: string | null;
  hostLabel: string;
  /** The host is offline, so the row shows its last known state. */
  offline: boolean;
  group: WorkspaceGroup;
  status: PluginWorkspaceStatus | null;
  /** Whose card `status` is. */
  agentId: string | null;
  hasAgent: boolean;
  /** Someone replied since the card was written. */
  outdated: boolean;
  /** What waits on the human, first one first. */
  moves: readonly WorkspaceMove[];
  /** Every move is something an agent asked, not a permission, a failure or an unread result. */
  movesAreAsks: boolean;
  /** What else it waits on. */
  waitsFor: readonly string[];
  /** The earliest date among the current milestones, `YYYY-MM-DD`. */
  due: string | null;
  /** When it last got further, in epoch ms. */
  since: number | null;
}

/**
 * The group behind the sidebar's state, which `deriveWorkspaceAttention` already decided. An idle
 * workspace whose own card isn't done isn't ready to close: nothing runs in it, so it waits.
 */
export function workspaceGroup(input: {
  bucket: SidebarStateBucket;
  snoozed: boolean;
  /** The human moved it to Done. */
  markedDone: boolean;
  cardState: PluginWorkspaceStatus["state"] | null;
  /** No card is here, but there may be one: don't call the work finished. */
  statusUnknown?: boolean;
}): WorkspaceGroup {
  if (input.snoozed) return "waiting";
  switch (input.bucket) {
    case "needs_input":
    case "failed":
    case "attention":
      return "needs_you";
    case "running":
    // An idle agent with live background work; the sidebar lists it under Working too.
    case "waiting":
      return "moving";
    case "blocked":
      return "waiting";
    case "done": {
      if (input.markedDone) return "ready";
      if (input.statusUnknown) return "waiting";
      return input.cardState === null || input.cardState === "done" ? "ready" : "waiting";
    }
  }
}

export function currentDue(status: PluginWorkspaceStatus | null): string | null {
  const now = status ? derivePlan(status, 1).now : null;
  return now?.kind === "text" ? now.due : null;
}

export interface WorkspaceSection {
  key: string;
  /** Set when grouped by status. */
  group: WorkspaceGroup | null;
  /** Set when grouped by project; null there means no project. */
  projectName: string | null;
  rows: WorkspaceRow[];
}

/** Rows with a date first, by date, then the one that has waited longest. */
function compareWithinGroup(a: WorkspaceRow, b: WorkspaceRow): number {
  if (a.due !== b.due) {
    if (a.due === null) return 1;
    if (b.due === null) return -1;
    return a.due < b.due ? -1 : 1;
  }
  const waited = (a.since ?? Infinity) - (b.since ?? Infinity);
  // Two rows without a time subtract to NaN.
  return waited || a.name.localeCompare(b.name) || a.key.localeCompare(b.key);
}

function compareRows(a: WorkspaceRow, b: WorkspaceRow): number {
  return GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group) || compareWithinGroup(a, b);
}

/**
 * The list's sections. By status they come in `GROUP_ORDER`; by project, the project with the most
 * urgent row comes first. Empty ones don't show.
 */
export function groupWorkspaceRows(
  rows: readonly WorkspaceRow[],
  groupBy: GroupBy,
): WorkspaceSection[] {
  const sections = new Map<string, WorkspaceSection>();
  for (const row of [...rows].sort(compareRows)) {
    const byStatus = groupBy === "status";
    const key = byStatus ? row.group : `project:${row.projectKey ?? ""}`;
    const section = sections.get(key);
    if (section) section.rows.push(row);
    else {
      sections.set(key, {
        key,
        group: byStatus ? row.group : null,
        projectName: byStatus ? null : row.projectName,
        rows: [row],
      });
    }
  }
  return [...sections.values()];
}

export interface BoardColumn {
  group: WorkspaceGroup;
  rows: readonly WorkspaceRow[];
}

/** Every status in order. An empty one stays, so the others keep their place. */
export function boardColumns(rows: readonly WorkspaceRow[]): BoardColumn[] {
  const sections = groupWorkspaceRows(rows, "status");
  return GROUP_ORDER.map((group) => ({
    group,
    rows: sections.find((section) => section.group === group)?.rows ?? [],
  }));
}

export interface WorkspaceHostNotice {
  serverId: string;
  label: string;
  /** Offline: none of its workspaces are known. Failed: it is online, but its workspaces didn't load. */
  kind: "offline" | "failed";
}

/** An offline host with rows gets no notice: its rows are dimmed, and their details name it. */
export function hostNotices(input: {
  hosts: readonly { serverId: string; label: string }[];
  rows: readonly Pick<WorkspaceRow, "serverId">[];
  offlineIds: ReadonlySet<string>;
  failedIds: ReadonlySet<string>;
}): WorkspaceHostNotice[] {
  const withRows = new Set(input.rows.map((row) => row.serverId));
  return input.hosts.flatMap(({ serverId, label }): WorkspaceHostNotice[] => {
    if (input.offlineIds.has(serverId))
      return withRows.has(serverId) ? [] : [{ serverId, label, kind: "offline" }];
    return input.failedIds.has(serverId) ? [{ serverId, label, kind: "failed" }] : [];
  });
}

/** Every word has to be somewhere in what the row says it is. */
export function filterWorkspaceRows(
  rows: readonly WorkspaceRow[],
  filter: {
    serverId: string | null;
    query: string;
    /** Null for every project. A workspace in no project is in no category, as in the sidebar. */
    matchesCategory: ((projectKey: string) => boolean) | null;
  },
): WorkspaceRow[] {
  const words = filter.query.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  return rows.filter((row) => {
    if (filter.serverId !== null && row.serverId !== filter.serverId) return false;
    if (
      filter.matchesCategory &&
      (row.projectKey === null || !filter.matchesCategory(row.projectKey))
    ) {
      return false;
    }
    if (words.length === 0) return true;
    const text = [row.name, row.status?.goal, row.projectName, row.hostLabel]
      .filter(Boolean)
      .join("\n")
      .toLocaleLowerCase();
    return words.every((word) => text.includes(word));
  });
}
