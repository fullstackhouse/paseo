import type { WorkspaceArchiveTarget } from "@/workspace/workspace-archive";
import type { ForkSource } from "./fork-host";

export type ForkArchiveTarget =
  | { kind: "workspace"; workspace: WorkspaceArchiveTarget }
  | { kind: "agent"; agentId: string };

/**
 * What Archive the original workspace archives once the fork's agent starts: the source workspace,
 * or only the source agent when it has none. Nothing when the fork landed in the source workspace.
 */
export function resolveForkArchiveTarget(
  source: ForkSource,
  created: WorkspaceArchiveTarget,
): ForkArchiveTarget | null {
  if (!source.workspaceId) {
    return { kind: "agent", agentId: source.agentId };
  }
  if (source.serverId === created.serverId && source.workspaceId === created.workspaceId) {
    return null;
  }
  return {
    kind: "workspace",
    workspace: { serverId: source.serverId, workspaceId: source.workspaceId },
  };
}
