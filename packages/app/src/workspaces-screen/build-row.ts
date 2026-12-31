import type { SidebarWorkspaceEntry } from "@/hooks/sidebar-workspaces-view-model";
import {
  isStatusOutdated,
  newestCardAgentId,
  newestReplyAt,
  partitionSummaryItems,
} from "@/panels/overview/model";
import type { WorkspaceSummaryItem } from "@/plugins/workspace-summary/store";
import type { Agent } from "@/stores/session-store";
import { deriveAttentionItems, type AttentionItem } from "@/workspace-attention/model";
import { deriveStatusCard } from "@/workspace-status/attention";
import { currentDue, workspaceGroup, type WorkspaceMove, type WorkspaceRow } from "./model";

/** Titles for what waits on the human without words of its own. */
export interface MoveLabels {
  permission: string;
  failed: string;
  unrecorded: string;
  finished: string;
}

/** One workspace as the Workspaces screen shows it. */
export function buildRow(input: {
  entry: SidebarWorkspaceEntry;
  hostLabel: string;
  offline: boolean;
  items: readonly WorkspaceSummaryItem[];
  agents: readonly Agent[];
  markedDone: boolean;
  agentTitle: (agentId: string, serverId: string | null) => string | null;
  labels: MoveLabels;
}): WorkspaceRow {
  const { entry, items, labels } = input;
  const agents = input.agents.filter((agent) => !agent.archivedAt);
  const item = partitionSummaryItems(items).status;
  const status = deriveStatusCard(item, items, input.agentTitle);
  const snoozed = Boolean(entry.snoozedAt);
  const group = workspaceGroup({
    bucket: entry.statusBucket,
    snoozed,
    // Statuses aren't kept over a restart, so an offline host's may be missing rather than unsent.
    statusUnknown: input.offline && status === null,
    markedDone: input.markedDone,
    cardState: status?.state ?? null,
  });
  // A snoozed workspace asks nothing of you until it wakes.
  const attention = snoozed
    ? []
    : deriveAttentionItems({ agents, summaryItems: items, pullRequest: null });
  const moves = attention.flatMap((wait) => movesFor(wait, agents, labels));
  const movesAreAsks =
    moves.length > 0 && attention.every(({ kind }) => kind === "plugin" || kind === "unrecorded");
  if (group === "needs_you" && moves.length === 0) {
    moves.push({ key: "finished", title: labels.finished, entry: null });
  }
  return {
    key: entry.workspaceKey,
    serverId: entry.serverId,
    workspaceId: entry.workspaceId,
    name: entry.name,
    projectKey: entry.projectViewKey,
    projectName: entry.projectName,
    hostLabel: input.hostLabel,
    offline: input.offline,
    group,
    status,
    agentId: newestCardAgentId(item),
    hasAgent: agents.length > 0,
    outdated:
      status !== null &&
      isStatusOutdated({
        updatedAt: status.updatedAt,
        agentRunning: agents.some((agent) => agent.status === "running"),
        lastPromptAt: newestReplyAt(agents),
      }),
    moves,
    movesAreAsks,
    waitsFor: (status?.blockedBy ?? []).map((blocker) => blocker.label),
    due: currentDue(status),
    since:
      status?.progress?.lastProgressAt ??
      status?.updatedAt ??
      entry.statusEnteredAt?.getTime() ??
      null,
  };
}

/** What one thing asks of the human, in the words Overview's Your move uses. */
function movesFor(
  attention: AttentionItem,
  agents: readonly Agent[],
  labels: MoveLabels,
): WorkspaceMove[] {
  const { key } = attention;
  switch (attention.kind) {
    case "permission": {
      const pending = agents.find((agent) => agent.id === attention.agentId)?.pendingPermissions;
      const request = pending?.find(({ id }) => attention.key.endsWith(`:${id}`));
      return [{ key, title: request?.title || request?.name || labels.permission, entry: null }];
    }
    case "plugin": {
      const { pluginId, itemId, title, entries = [] } = attention.item;
      if (entries.length === 0) return [{ key, title, entry: null }];
      // Not `key`: a plugin changes its item's key when a new entry arrives.
      return entries.map((entry) => ({
        key: `entry:${pluginId}:${itemId}:${entry.id}`,
        title: entry.title,
        entry: { pluginId, itemId, entryId: entry.id },
      }));
    }
    case "unrecorded": {
      // Its card says what it waits for, even though no ask does. The item's own status may be
      // another chat's.
      const card = attention.item.cards?.find(({ agentId }) => agentId === attention.agentId);
      const { pluginId, itemId } = attention.item;
      // The card's plugin renders it with the agent as the entry.
      return [
        {
          key: `entry:${pluginId}:${itemId}:${attention.agentId}`,
          title: card?.status?.summary ?? labels.unrecorded,
          entry: { pluginId, itemId, entryId: attention.agentId },
        },
      ];
    }
    case "failed":
      return [{ key, title: labels.failed, entry: null }];
    default:
      return [];
  }
}
