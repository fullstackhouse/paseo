import type { AgentManager } from "./agent/agent-manager.js";
import type { WorkspaceRegistry } from "./workspace-registry.js";

export interface WorkspaceBackgroundDependencies {
  workspaceRegistry: Pick<WorkspaceRegistry, "update">;
  agentManager: Pick<AgentManager, "clearWorkspaceAgentsBackground" | "republishWorkspaceAgents">;
}

/**
 * FSH: moves a workspace into or out of the background. Returns false when the workspace is gone.
 * Leaving the background clears its agents' own flag too, and every session's agent lists filter
 * on workspace visibility, so its agents are re-announced.
 */
export async function setWorkspaceBackground(
  dependencies: WorkspaceBackgroundDependencies,
  workspaceId: string,
  background: boolean,
): Promise<boolean> {
  let changed = false;
  const updated = await dependencies.workspaceRegistry.update(workspaceId, (existing) => {
    if (existing.background === background) return existing;
    changed = true;
    return { ...existing, background, updatedAt: new Date().toISOString() };
  });
  if (!updated) return false;
  if (!changed) return true;
  if (!background) await dependencies.agentManager.clearWorkspaceAgentsBackground(workspaceId);
  await dependencies.agentManager.republishWorkspaceAgents(workspaceId);
  return true;
}
