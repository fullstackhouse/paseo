import equal from "fast-deep-equal";
import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { useShallow } from "zustand/shallow";
import {
  createSidebarWorkspacePlacementSelector,
  type SidebarWorkspaceEntry,
} from "@/hooks/sidebar-workspaces-view-model";
import { useSidebarWorkspaceEntries } from "@/hooks/use-sidebar-workspace-entries";
import {
  workspaceSummaryStore,
  type WorkspaceSummaryItem,
} from "@/plugins/workspace-summary/store";
import {
  getHostRuntimeStore,
  useHostRegistryLoaded,
  useHostRuntimeConnectionStatuses,
  useHosts,
} from "@/runtime/host-runtime";
import { agentsInWorkspace } from "@/stores/agents-in-workspace";
import { useSessionStore } from "@/stores/session-store";
import {
  useWorkspaceDirectoryServerIds,
  useWorkspaceStructure,
} from "@/stores/session-store-hooks";
import { buildRow, type MoveLabels } from "./build-row";
import type { WorkspaceRow } from "./model";

export interface WorkspaceHostNotice {
  serverId: string;
  label: string;
  /** Offline: its rows show their last known state. Failed: it is online but sent no workspaces. */
  kind: "offline" | "failed";
  count: number;
}

export interface WorkspaceRowsState {
  rows: readonly WorkspaceRow[];
  notices: readonly WorkspaceHostNotice[];
  /** A host may still send workspaces, and none are here yet. */
  loading: boolean;
}

const EMPTY_ROWS: ReadonlyMap<string, WorkspaceRow> = new Map();
const NO_ITEMS: readonly WorkspaceSummaryItem[] = [];

/** Every open workspace on every host, as the Workspaces screen shows it. */
export function useWorkspaceRows(): WorkspaceRowsState {
  const { t } = useTranslation();
  const hosts = useHosts();
  const registryLoaded = useHostRegistryLoaded();
  const serverIds = useMemo(() => hosts.map((host) => host.serverId), [hosts]);
  useDirectoryDemand(serverIds);
  const connections = useHostRuntimeConnectionStatuses(serverIds);
  const failedIds = useFailedDirectories(serverIds);
  const loadedIds = useWorkspaceDirectoryServerIds(serverIds);
  const entries = useAllWorkspaceEntries(loadedIds);
  const agents = useSessionStore(
    useShallow((state) => serverIds.map((serverId) => state.sessions[serverId]?.agents)),
  );
  const workspaces = useSessionStore(
    useShallow((state) => serverIds.map((serverId) => state.sessions[serverId]?.workspaces)),
  );
  const summaryItems = useSyncExternalStore(
    workspaceSummaryStore.subscribe,
    workspaceSummaryStore.getSnapshot,
    workspaceSummaryStore.getSnapshot,
  );
  const labels = useMemo(
    (): MoveLabels => ({
      permission: t("panels.overview.permissionTitle"),
      failed: t("panels.overview.failedReason"),
      unrecorded: t("panels.overview.unrecordedTitle"),
      finished: t("workspacesScreen.seeResult"),
    }),
    [t],
  );
  const previous = useRef(EMPTY_ROWS);
  const rows = useMemo(() => {
    const itemsByWorkspace = groupItems(summaryItems);
    const next = new Map<string, WorkspaceRow>();
    for (const entry of entries.values()) {
      const at = serverIds.indexOf(entry.serverId);
      // Background workspaces are scheduled runs; the sidebar hides them too.
      if (at === -1 || entry.background || entry.archivingAt) continue;
      const row = buildRow({
        entry,
        hostLabel: hosts[at]?.label ?? entry.serverId,
        offline: isOffline(connections.get(entry.serverId)),
        items: itemsByWorkspace.get(`${entry.serverId}:${entry.workspaceId}`) ?? NO_ITEMS,
        agents: agentsInWorkspace(agents[at], entry.workspaceId),
        markedDone: workspaces[at]?.get(entry.workspaceId)?.manualGroup?.group === "done",
        agentTitle: (agentId, host) =>
          agents[host ? serverIds.indexOf(host) : at]?.get(agentId)?.title ?? null,
        labels,
      });
      // An unchanged row keeps its identity, so only the rows that changed draw again.
      const before = previous.current.get(row.key);
      next.set(row.key, before && equal(before, row) ? before : row);
    }
    previous.current = next;
    return [...next.values()];
  }, [agents, connections, entries, hosts, labels, serverIds, summaryItems, workspaces]);

  return useMemo(() => {
    const notices = hosts.flatMap(({ serverId, label }): WorkspaceHostNotice[] => {
      const count = rows.filter((row) => row.serverId === serverId).length;
      if (isOffline(connections.get(serverId)))
        return [{ serverId, label, kind: "offline", count }];
      return failedIds.has(serverId) ? [{ serverId, label, kind: "failed", count }] : [];
    });
    const settled = (serverId: string) =>
      loadedIds.includes(serverId) || notices.some((notice) => notice.serverId === serverId);
    return {
      rows,
      notices,
      loading: rows.length === 0 && (!registryLoaded || !serverIds.every(settled)),
    };
  }, [connections, failedIds, hosts, loadedIds, registryLoaded, rows, serverIds]);
}

function isOffline(status: string | undefined): boolean {
  return status === "offline" || status === "error";
}

function useAllWorkspaceEntries(loadedIds: string[]): ReadonlyMap<string, SidebarWorkspaceEntry> {
  const { projects, unownedWorkspaceKeys } = useWorkspaceStructure(loadedIds);
  const select = useMemo(createSidebarWorkspacePlacementSelector, []);
  const { workspaces } = useMemo(
    () => select({ projects, unownedWorkspaceKeys, serverIds: loadedIds }),
    [loadedIds, projects, select, unownedWorkspaceKeys],
  );
  return useSidebarWorkspaceEntries(workspaces);
}

/** Keeps every host sending its workspaces while the screen is open; a closed sidebar doesn't. */
function useDirectoryDemand(serverIds: readonly string[]): void {
  useEffect(() => {
    const runtime = getHostRuntimeStore();
    const releases = serverIds.map((serverId) => runtime.acquireDirectoryDemand(serverId));
    return () => releases.forEach((release) => release());
  }, [serverIds]);
}

/** Hosts that answered with an error before they ever sent their workspaces. */
function useFailedDirectories(serverIds: readonly string[]): ReadonlySet<string> {
  const runtime = getHostRuntimeStore();
  const read = () =>
    serverIds
      .filter(
        (serverId) =>
          runtime.getSnapshot(serverId)?.agentDirectoryStatus === "error_before_first_success",
      )
      .join("\n");
  const failed = useSyncExternalStore((onChange) => runtime.subscribeAll(onChange), read, read);
  return useMemo(() => new Set(failed ? failed.split("\n") : []), [failed]);
}

function groupItems(
  items: readonly WorkspaceSummaryItem[],
): ReadonlyMap<string, readonly WorkspaceSummaryItem[]> {
  const grouped = new Map<string, WorkspaceSummaryItem[]>();
  for (const item of items) {
    const key = `${item.serverId}:${item.workspaceId}`;
    const list = grouped.get(key);
    if (list) list.push(item);
    else grouped.set(key, [item]);
  }
  return grouped;
}
