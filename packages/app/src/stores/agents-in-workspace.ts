import type { Agent } from "@/stores/session-store";
import { normalizeWorkspaceOpaqueId } from "@/utils/workspace-identity";

const NO_AGENTS: readonly Agent[] = [];
const agentsByWorkspace = new WeakMap<ReadonlyMap<string, Agent>, Map<string, Agent[]>>();

/**
 * A host's agents in one workspace. Session selectors run on every store write (stream chunks
 * included), so the per-workspace index is built once per agents map, not per call.
 */
export function agentsInWorkspace(
  agents: ReadonlyMap<string, Agent> | undefined,
  workspaceId: string,
): readonly Agent[] {
  if (!agents) return NO_AGENTS;
  let index = agentsByWorkspace.get(agents);
  if (!index) {
    index = new Map();
    for (const agent of agents.values()) {
      const key = normalizeWorkspaceOpaqueId(agent.workspaceId) ?? "";
      const list = index.get(key);
      if (list) list.push(agent);
      else index.set(key, [agent]);
    }
    agentsByWorkspace.set(agents, index);
  }
  return index.get(normalizeWorkspaceOpaqueId(workspaceId) ?? "") ?? NO_AGENTS;
}
