import { useWorkspaceLayoutStore } from "@/stores/workspace-layout-store";
import { usePanelStore } from "@/stores/panel-store";
import { noteExplicitExplorerReveal } from "@/workspace-attention/explicit-reveal";

/**
 * What the app's overlays (a phone's Explorer and agent list, the touch agent list) do when a
 * workspace is arranged. There is one of each, over whatever screen the user is on. `follow` moves
 * them so the change can be seen. `keep` leaves them as they are, for a workspace that is not the
 * one on screen.
 */
export type AppOverlays = "follow" | "keep";

/**
 * Reveals the actual destination after placement and deduplication, including existing tabs.
 * `entering` marks a navigation into the workspace from outside it: an Explorer tab it reveals then
 * stays selected through the workspace's entry decision. Tab clicks inside the workspace leave it off.
 */
export function revealWorkspaceTab(
  workspaceKey: string,
  tabId: string | null,
  {
    overlays = "follow",
    entering = false,
  }: { overlays?: AppOverlays; entering?: boolean } = {},
): string | null {
  if (!tabId) return null;
  const store = useWorkspaceLayoutStore.getState();
  const destination = store.getTabDestination(workspaceKey, tabId);
  // Opening a sheet already reveals it, preserving the surface underneath.
  if (!destination) return null;
  if (destination.kind === "sheet") return tabId;
  store.focusTab(workspaceKey, tabId);
  if (entering && destination.host === "explorer") noteExplicitExplorerReveal(workspaceKey);
  if (overlays === "keep") return tabId;
  const panels = usePanelStore.getState();
  if (store.layoutMode === "compact" && destination.host === "explorer") {
    panels.showMobileFileExplorer();
  } else {
    panels.showMobileAgent();
  }
  return tabId;
}
