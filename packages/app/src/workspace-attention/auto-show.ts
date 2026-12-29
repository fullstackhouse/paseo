import { useCallback, useEffect, useRef } from "react";
import { useSettings } from "@/hooks/use-settings";
import {
  useWorkspaceLayoutStore,
  useWorkspaceLayoutStoreHydrated,
} from "@/stores/workspace-layout-store";
import { collectAllTabs } from "@/stores/workspace-layout-actions";
import { openExplorerSidebarView, showExplorerSidebar } from "@/workspace-tabs/explorer-sidebar";
import type {
  ExplorerOnWorkspaceEnter,
  ExplorerOnWorkspaceEnterTab,
} from "@/hooks/use-settings/storage";
import { useWorkspaceAttention } from "./attention";
import { takeExplicitExplorerReveal } from "./explicit-reveal";
import { useSessionStore } from "@/stores/session-store";
import {
  decideExplorerAutoShow,
  hasRunningAgent,
  pickAttentionTab,
  type AttentionItem,
} from "./model";

/** Shows Explorer, a drawer on phones, on the tab that belongs to an attention item. */
export function showExplorerForAttention(workspaceKey: string, item: AttentionItem): void {
  const isCompact = useWorkspaceLayoutStore.getState().layoutMode === "compact";
  switch (item.kind) {
    case "plugin":
    case "unrecorded": {
      const paneId = showExplorerSidebar({ isCompact, workspaceKey });
      const panelId = item.item.panelId;
      if (!panelId || !paneId) return;
      useWorkspaceLayoutStore.getState().openTab({
        workspaceKey,
        target: { kind: "plugin", pluginId: item.item.pluginId, panelId, context: "workspace" },
        intent: "reveal",
        placement: { mode: "pane", paneId },
      });
      return;
    }
    case "pr-checks-failed":
    case "pr-ready":
    case "pr-merged":
      openExplorerSidebarView({ isCompact, workspaceKey, view: "pr" });
      return;
    case "permission":
    case "failed":
      // The agent tab lives in the main pane, and entering a workspace already focuses the agent
      // that needs attention, so Explorer keeps the tab it last showed.
      showExplorerSidebar({ isCompact, workspaceKey });
      return;
  }
}

function hasOverviewTab(workspaceKey: string): boolean {
  const layout = useWorkspaceLayoutStore.getState().layoutByWorkspace[workspaceKey];
  return Boolean(
    layout && collectAllTabs(layout.root).some((tab) => tab.target.kind === "overview"),
  );
}

/** Shows Explorer on its Overview tab when the workspace still has one; closing it is respected. */
function showExplorerOnOverview(workspaceKey: string, hasOverview: boolean): void {
  const paneId = showExplorerSidebar({ isCompact: false, workspaceKey });
  const store = useWorkspaceLayoutStore.getState();
  if (!paneId || !hasOverview) return;
  store.openTab({
    workspaceKey,
    target: { kind: "overview" },
    intent: "reveal",
    placement: { mode: "pane", paneId },
  });
}

/** What entering a workspace does to Explorer, once per entry. Exported for tests. */
export function applyExplorerEntryDecision(input: {
  serverId: string;
  workspaceId: string;
  workspaceKey: string;
  setting: ExplorerOnWorkspaceEnter;
  tabSetting: ExplorerOnWorkspaceEnterTab;
  items: readonly AttentionItem[];
}): void {
  const { serverId, workspaceId, workspaceKey, setting, tabSetting, items } = input;
  const store = useWorkspaceLayoutStore.getState();
  store.autoOpenOverviewTab(workspaceKey);
  // Entered by opening an Explorer tab: that tab stays selected; its items wait for the next entry.
  if (takeExplicitExplorerReveal(workspaceKey)) return;
  const decision = decideExplorerAutoShow({
    setting,
    items,
    record: store.explorerAttentionByWorkspace[workspaceKey] ?? null,
  });
  const hasOverview = hasOverviewTab(workspaceKey);
  if (decision.kind === "show") {
    showExplorerOnOverview(workspaceKey, hasOverview);
  } else if (decision.kind === "item") {
    const tab = pickAttentionTab({
      tabSetting,
      item: decision.item,
      hasOverview,
      agentRunning: hasRunningAgent(
        useSessionStore.getState().sessions[serverId]?.agents,
        workspaceId,
      ),
    });
    if (tab === "overview") showExplorerOnOverview(workspaceKey, hasOverview);
    else showExplorerForAttention(workspaceKey, decision.item);
    store.setExplorerAttention(workspaceKey, {
      hidden: false,
      seenKeys: items.map((item) => item.key),
    });
  }
}

/**
 * Desktop: shows Explorer on entering a workspace, per the "Open Explorer when entering a workspace"
 * setting. Returns the handler the Explorer toggle calls, so hiding it is remembered.
 */
export function useExplorerAutoShow(input: {
  serverId: string;
  workspaceId: string;
  workspaceKey: string | null;
  workspaceActive: boolean;
  isCompact: boolean;
}): { onExplorerToggled: (nowOpen: boolean) => void } {
  const { serverId, workspaceId, workspaceKey, workspaceActive, isCompact } = input;
  const hydrated = useWorkspaceLayoutStoreHydrated();
  const setting = useSettings((settings) => settings.explorerOnWorkspaceEnter);
  const tabSetting = useSettings((settings) => settings.explorerOnWorkspaceEnterTab);
  const items = useWorkspaceAttention(serverId, workspaceId);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const decidedForRef = useRef<string | null>(null);

  useEffect(() => {
    if (!workspaceActive) {
      decidedForRef.current = null;
      return;
    }
    if (!hydrated || isCompact || !workspaceKey || decidedForRef.current === workspaceKey) return;
    decidedForRef.current = workspaceKey;
    applyExplorerEntryDecision({
      serverId,
      workspaceId,
      workspaceKey,
      setting,
      tabSetting,
      items: itemsRef.current,
    });
  }, [
    hydrated,
    isCompact,
    serverId,
    setting,
    tabSetting,
    workspaceActive,
    workspaceId,
    workspaceKey,
  ]);

  const onExplorerToggled = useCallback(
    (nowOpen: boolean) => {
      if (isCompact || !workspaceKey) return;
      useWorkspaceLayoutStore.getState().setExplorerAttention(workspaceKey, {
        hidden: !nowOpen,
        seenKeys: itemsRef.current.map((item) => item.key),
      });
    },
    [isCompact, workspaceKey],
  );
  return { onExplorerToggled };
}
