import { navigateToWorkspace } from "@/stores/navigation-active-workspace-store";
import { navigateToAgent } from "@/utils/navigate-to-agent";
import { openExternalUrl } from "@/utils/open-external-url";
import { parsePaseoAppLink, type PaseoAppLink } from "@/utils/paseo-app-link";
import {
  filePathFromFileUrl,
  findWorkspaceForFile,
  type WorkspaceFileTarget,
} from "@/utils/file-url-link";
import { useSessionStore } from "@/stores/session-store";
import { requestWorkspaceRecoveryFromLink } from "@/workspace-recovery/link-requests";

export interface AppLinkNavigation {
  requestWorkspaceRecovery: (input: { serverId: string; workspaceId: string }) => void;
  navigateToWorkspace: (input: { serverId: string; workspaceId: string }) => void;
  navigateToAgent: (input: { serverId: string; agentId: string }) => void;
}

const DEFAULT_APP_LINK_NAVIGATION: AppLinkNavigation = {
  requestWorkspaceRecovery: requestWorkspaceRecoveryFromLink,
  navigateToWorkspace,
  navigateToAgent,
};

/** Opens a parsed `paseo://` link through `navigation`. */
export function openPaseoAppLinkWith(link: PaseoAppLink, navigation: AppLinkNavigation): void {
  if (link.kind === "workspace") {
    const target = { serverId: link.serverId, workspaceId: link.workspaceId };
    navigation.requestWorkspaceRecovery(target);
    navigation.navigateToWorkspace(target);
    return;
  }
  navigation.navigateToAgent({ serverId: link.serverId, agentId: link.agentId });
}

/** Opens a parsed `paseo://` link inside the app instead of handing it to the OS. */
export function openPaseoAppLink(link: PaseoAppLink): void {
  openPaseoAppLinkWith(link, DEFAULT_APP_LINK_NAVIGATION);
}

export interface LinkOpeners {
  openAppLink: (link: PaseoAppLink) => void;
  /** The workspace file a `file://` link names, or null when no open workspace holds it. */
  findWorkspaceFile: (path: string) => WorkspaceFileTarget | null;
  openWorkspaceFile: (target: WorkspaceFileTarget) => void;
  openExternal: (url: string) => Promise<void>;
}

/** Opens a file in its workspace's file tab, so HTML gets the preview on every platform. */
export function openWorkspaceFile(target: WorkspaceFileTarget): void {
  const workspace = { serverId: target.serverId, workspaceId: target.workspaceId };
  requestWorkspaceRecoveryFromLink(workspace);
  navigateToWorkspace({ ...workspace, target: { kind: "file", path: target.path } });
}

function findOpenWorkspaceFile(path: string): WorkspaceFileTarget | null {
  const sessions = useSessionStore.getState().sessions;
  return findWorkspaceForFile(
    path,
    Object.entries(sessions).map(([serverId, session]) => ({
      serverId,
      workspaces: session?.workspaces.values() ?? [],
    })),
  );
}

const DEFAULT_LINK_OPENERS: LinkOpeners = {
  openAppLink: openPaseoAppLink,
  findWorkspaceFile: findOpenWorkspaceFile,
  openWorkspaceFile,
  openExternal: openExternalUrl,
};

/**
 * Sends a `paseo://` workspace or agent link to `openAppLink`, a `file://` link inside a workspace
 * to that workspace's file tab, and any other URL to `openExternal`.
 */
export async function openLinkWith(url: string, openers: LinkOpeners): Promise<void> {
  const appLink = parsePaseoAppLink(url);
  if (appLink) {
    openers.openAppLink(appLink);
    return;
  }
  const filePath = filePathFromFileUrl(url);
  const workspaceFile = filePath ? openers.findWorkspaceFile(filePath) : null;
  if (workspaceFile) {
    openers.openWorkspaceFile(workspaceFile);
    return;
  }
  await openers.openExternal(url);
}

/**
 * Opens `paseo://` workspace and agent links and `file://` links inside a workspace in the app, and
 * http(s) links outside it. Other URLs, including `paseo://` links to anything else, are ignored.
 */
export function openUrlOrPaseoAppLink(url: string): Promise<void> {
  return openLinkWith(url, DEFAULT_LINK_OPENERS);
}
