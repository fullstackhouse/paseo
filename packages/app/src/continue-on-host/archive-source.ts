import type { WorkspaceArchiveTarget } from "@/workspace/workspace-archive";
import type { ContinueSource } from "./form-model";

export interface MovedSourceArchiver {
  archiveWorkspace: (workspace: WorkspaceArchiveTarget) => Promise<void>;
  archiveAgent: (agentId: string) => Promise<void>;
}

/**
 * After a Move starts the new agent, the source goes away: its workspace, or the agent alone when it
 * has no workspace. A Fork leaves the source running.
 */
export async function archiveMovedSource(
  source: ContinueSource,
  archiver: MovedSourceArchiver,
): Promise<void> {
  if (source.intent !== "move") return;
  if (source.workspaceId) {
    await archiver.archiveWorkspace({ serverId: source.serverId, workspaceId: source.workspaceId });
    return;
  }
  await archiver.archiveAgent(source.agentId);
}
