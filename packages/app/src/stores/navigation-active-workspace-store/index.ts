import { revealWorkspaceTab } from "@/workspace-tabs/navigation";
import { usePanelStore } from "@/stores/panel-store";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useLocalSearchParams, usePathname } from "expo-router";
import { useEffect, useSyncExternalStore } from "react";
import {
  createLastWorkspaceSelectionStore,
  LAST_WORKSPACE_SELECTION_STORAGE_KEY,
  type ActiveWorkspaceSelection,
  type LastWorkspaceSelectionStorage,
} from "@/stores/last-workspace-selection";
import {
  navigateToLastWorkspace as navigateToLastWorkspacePure,
  navigateToWorkspace as navigateToWorkspacePure,
  parseActiveWorkspaceSelection,
  type NavigateToWorkspaceDeps,
  type NavigateToWorkspaceInput,
} from "./navigation";
import { useSessionStore } from "@/stores/session-store";
import { useWorkspaceLayoutStore } from "@/stores/workspace-layout-store";
import { stripHostWorkspaceRouteEchoSearchFromBrowserUrlAfterCommit } from "@/utils/host-route-browser";
import { navigateToHostWorkspaceRoute } from "@/navigation/workspace-route-navigation";
import { clearSettingsSidebarVisit } from "@/navigation/settings-presentation/session";
import { recordWorkspaceVisit } from "@/workspace-switcher/mru";
import { parseWorkspaceRef, type WorkspaceRef } from "@/workspace/ref";
import { useHasHydratedWorkspaces, useWorkspaceExists } from "@/stores/session-store-hooks";

export type { ActiveWorkspaceSelection } from "@/stores/last-workspace-selection";
export type { NavigateToWorkspaceInput } from "./navigation";

const lastWorkspaceSelectionStorage: LastWorkspaceSelectionStorage = {
  read: () => AsyncStorage.getItem(LAST_WORKSPACE_SELECTION_STORAGE_KEY),
  write: (value) => AsyncStorage.setItem(LAST_WORKSPACE_SELECTION_STORAGE_KEY, value),
  clear: () => AsyncStorage.removeItem(LAST_WORKSPACE_SELECTION_STORAGE_KEY),
};

const lastWorkspaceSelectionStore = createLastWorkspaceSelectionStore(
  lastWorkspaceSelectionStorage,
);

const beforeNavigateListeners = new Set<() => void>();

/**
 * Runs synchronously at the entry of `navigateToWorkspace`, before layout, focus, or route state
 * is touched, so a pending sidebar workspace switch can cancel if an external navigation wins.
 */
export function registerBeforeNavigateToWorkspaceListener(listener: () => void): () => void {
  beforeNavigateListeners.add(listener);
  return () => {
    beforeNavigateListeners.delete(listener);
  };
}

function notifyBeforeNavigateToWorkspace(): void {
  for (const listener of beforeNavigateListeners) {
    listener();
  }
}

function navigateDeps(): NavigateToWorkspaceDeps {
  return {
    beforeNavigate: notifyBeforeNavigateToWorkspace,
    revealTab: (workspaceKey, tabId) => revealWorkspaceTab(workspaceKey, tabId, { entering: true }),
    clearSettingsSidebarReturn: clearSettingsSidebarVisit,
    revealWorkspace: (workspaceKey, surface) => {
      useWorkspaceLayoutStore.getState().focusWorkspace(workspaceKey);
      const panels = usePanelStore.getState();
      if (surface === "sidebar") panels.showMobileAgentList();
      else panels.showMobileAgent();
    },
    getSessionWorkspaces: (serverId) => useSessionStore.getState().sessions[serverId]?.workspaces,
    getSessionAgents: (serverId) =>
      useSessionStore.getState().sessions[serverId]?.agents.values() ?? [],
    isWorkspaceLayoutHydrated: () => useWorkspaceLayoutStore.persist.hasHydrated(),
    deferOpenTab: (input) => useWorkspaceLayoutStore.getState().deferOpenTab(input),
    openTab: (input) => useWorkspaceLayoutStore.getState().openTab(input),
    rememberLastWorkspace: (selection) => {
      lastWorkspaceSelectionStore.remember(selection);
      recordWorkspaceVisit(selection);
    },
    navigateToRoute: (route) => {
      navigateToHostWorkspaceRoute(route);
      stripHostWorkspaceRouteEchoSearchFromBrowserUrlAfterCommit();
    },
  };
}

export function hydrateLastWorkspaceSelection(): Promise<void> {
  return lastWorkspaceSelectionStore.hydrate();
}

export function getLastWorkspaceSelection(): ActiveWorkspaceSelection | null {
  return lastWorkspaceSelectionStore.getSelection();
}

/**
 * Forgets the workspace the app reopened at startup, so a workspace that no longer exists on
 * its host is not reopened on every launch. Returns false when the user has since navigated
 * to another workspace.
 */
export function forgetRestoredWorkspaceSelection(selection: ActiveWorkspaceSelection): boolean {
  return lastWorkspaceSelectionStore.forgetRestored(selection);
}

export function getIsLastWorkspaceSelectionHydrated(): boolean {
  return lastWorkspaceSelectionStore.isHydrated();
}

export function navigateToWorkspace(input: NavigateToWorkspaceInput): string {
  return navigateToWorkspacePure(input, navigateDeps());
}

export function navigateToLastWorkspace(): boolean {
  return navigateToLastWorkspacePure({
    ...navigateDeps(),
    getLastWorkspaceSelection: () => lastWorkspaceSelectionStore.getSelection(),
  });
}

export function useActiveWorkspaceSelection(): ActiveWorkspaceSelection | null {
  const params = useLocalSearchParams<{
    serverId?: string | string[];
    workspaceId?: string | string[];
  }>();
  const selection = parseActiveWorkspaceSelection({ pathname: usePathname(), params });
  const serverId = selection?.serverId ?? null;
  const workspaceId = selection?.workspaceId ?? null;
  // Save only a workspace the host's loaded list confirms. A route can point at a workspace
  // archived elsewhere (a reload, a link): saving it before the list arrives, or from a cached
  // list that still has it, would make the next launch reopen "Workspace unavailable" and
  // replace a live saved workspace. In-app navigation saves through `navigateToWorkspace`.
  const hasHydratedWorkspaces = useHasHydratedWorkspaces(serverId);
  const workspaceExists = useWorkspaceExists(serverId, workspaceId);
  const isConfirmed = hasHydratedWorkspaces && workspaceExists;
  useEffect(() => {
    if (!serverId || !workspaceId || !isConfirmed) {
      return;
    }
    lastWorkspaceSelectionStore.remember({ serverId, workspaceId });
    recordWorkspaceVisit({ serverId, workspaceId });
  }, [isConfirmed, serverId, workspaceId]);
  return selection;
}

export function useActiveWorkspaceRef(): WorkspaceRef | null {
  const selection = useActiveWorkspaceSelection();
  return selection ? parseWorkspaceRef(selection) : null;
}

export function useLastWorkspaceSelection(): ActiveWorkspaceSelection | null {
  return useSyncExternalStore(
    lastWorkspaceSelectionStore.subscribe,
    getLastWorkspaceSelection,
    getLastWorkspaceSelection,
  );
}

export function useIsLastWorkspaceSelectionHydrated(): boolean {
  return useSyncExternalStore(
    lastWorkspaceSelectionStore.subscribe,
    getIsLastWorkspaceSelectionHydrated,
    getIsLastWorkspaceSelectionHydrated,
  );
}
