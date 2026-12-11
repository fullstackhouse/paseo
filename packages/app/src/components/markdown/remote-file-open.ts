import { normalizeInlinePathTarget, type InlinePathTarget } from "@/assistant-file-links/parse";
import type { NavigateToWorkspaceInput } from "@/stores/navigation-active-workspace-store/navigation";
import {
  createWorkspaceFileTabTarget,
  normalizeWorkspaceFileLocation,
} from "@/workspace/file-open";

export interface RemoteFileNavigation {
  requestWorkspaceRecovery: (input: { serverId: string; workspaceId: string }) => void;
  navigateToWorkspace: (input: NavigateToWorkspaceInput) => unknown;
}

/** Opens a Markdown path in its workspace's file tab; a folder opens the workspace. */
export function openRemoteWorkspaceFile(
  input: {
    serverId: string;
    workspaceId: string;
    workspaceRoot: string | undefined;
    target: InlinePathTarget;
  },
  navigation: RemoteFileNavigation,
): void {
  const workspace = { serverId: input.serverId, workspaceId: input.workspaceId };
  const normalized = normalizeInlinePathTarget(input.target.path, input.workspaceRoot);
  const location = normalized?.file
    ? normalizeWorkspaceFileLocation({
        path: normalized.file,
        lineStart: input.target.lineStart,
        lineEnd: input.target.lineEnd,
      })
    : null;
  navigation.requestWorkspaceRecovery(workspace);
  navigation.navigateToWorkspace(
    location ? { ...workspace, target: createWorkspaceFileTabTarget(location) } : workspace,
  );
}
