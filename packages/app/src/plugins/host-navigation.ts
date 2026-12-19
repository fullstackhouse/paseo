import type { PluginSurfaceProps } from "@getpaseo/plugin/client";
import { useSessionStore } from "@/stores/session-store";
import { resolveWorkspaceMapKeyByIdentity } from "@/utils/workspace-identity";
import { useMemo } from "react";
import { navigateToWorkspace } from "@/stores/navigation-active-workspace-store";
import { navigateToAgent } from "@/utils/navigate-to-agent";
import { openPluginScreenRoute } from "@/navigation/plugin-screen-navigation";
import { getHostRuntimeStore, isHostRuntimeConnected } from "@/runtime/host-runtime";
import { requestTimelineJump } from "@/agent-stream/timeline-jump/pending";

import { getIsElectron } from "@/constants/platform";
import { createWorkspaceBrowser } from "@/desktop/browser/store";
import { showWorkspaceExplorer } from "./explorer-placement";
import { createPluginHostNavigation } from "./host-navigation-model";
import { useSidebarViewStore } from "@/stores/sidebar-view-store";
import { pluginRegistry } from "./registry";
import { buildPluginSurfaceRoute } from "./routes";

export function usePluginHostNavigation(
  serverId: string,
): NonNullable<PluginSurfaceProps["navigation"]> {
  return useMemo(
    () =>
      createPluginHostNavigation(serverId, {
        browserAvailable: getIsElectron(),
        isHostRegistered: (targetServerId) =>
          getHostRuntimeStore()
            .getHosts()
            .some((host) => host.serverId === targetServerId),
        openAgent: ({ serverId: targetServerId, agentId, timelinePosition }) => {
          // Set before navigating so a chat that is already open picks it up too.
          if (timelinePosition) requestTimelineJump(targetServerId, agentId, timelinePosition);
          return navigateToAgent({ serverId: targetServerId, agentId });
        },
        openWorkspace: navigateToWorkspace,
        createBrowser: createWorkspaceBrowser,
        focusHost: (targetServerId) => useSidebarViewStore.getState().focusHost(targetServerId),
        isHostOnline: (targetServerId) =>
          isHostRuntimeConnected(getHostRuntimeStore().getSnapshot(targetServerId)),
        listPlugins: () => pluginRegistry.getSnapshot(),
        openScreen: ({ serverId: targetServerId, pluginId, screenId, params }) =>
          openPluginScreenRoute(
            buildPluginSurfaceRoute(
              targetServerId,
              pluginId,
              { kind: "surface", id: screenId },
              params,
            ),
          ),
        resolveWorkspace: ({ serverId: targetServerId, workspaceId }) =>
          resolveWorkspaceMapKeyByIdentity({
            workspaces: useSessionStore.getState().sessions[targetServerId]?.workspaces,
            workspaceId,
          }),
        showExplorer: ({ serverId: targetServerId, workspaceId }) =>
          showWorkspaceExplorer(targetServerId, workspaceId),
      }),
    [serverId],
  );
}
