import { navigateToWorkspace } from "@/stores/navigation-active-workspace-store";
import { useSessionStore } from "@/stores/session-store";
import { filePathFromFileUrl, findWorkspaceForFile } from "@/utils/file-url-link";
import { openExternalUrl } from "@/utils/open-external-url";

/**
 * FSH: opens a `file://` link in the file tab of the deepest open workspace whose directory holds
 * the file, so an HTML report gets the preview on every platform. False when the URL is not a
 * `file://` link or no open workspace holds the file.
 */
export function openFileUrlInWorkspace(url: string): boolean {
  const filePath = filePathFromFileUrl(url);
  if (!filePath) return false;
  const sessions = useSessionStore.getState().sessions;
  const target = findWorkspaceForFile(
    filePath,
    Object.entries(sessions).map(([serverId, session]) => ({
      serverId,
      workspaces: session?.workspaces.values() ?? [],
    })),
  );
  if (!target) return false;
  navigateToWorkspace({
    serverId: target.serverId,
    workspaceId: target.workspaceId,
    target: { kind: "file", path: target.path },
  });
  return true;
}

/** Upstream's opener, with `file://` links inside an open workspace opened there instead. */
export async function openUrlInWorkspaceOrExternal(url: string): Promise<void> {
  if (openFileUrlInWorkspace(url)) return;
  await openExternalUrl(url);
}
