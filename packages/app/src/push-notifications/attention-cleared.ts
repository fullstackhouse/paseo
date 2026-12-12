import { AGENT_ATTENTION_CLEARED_PUSH_KIND } from "@getpaseo/protocol/agent-attention-notification";

export const ATTENTION_CLEARED_TASK = "paseo-agent-attention-cleared";

export interface AgentNotificationTarget {
  serverId: string;
  agentId: string;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value === "string") {
    try {
      return asRecord(JSON.parse(value));
    } catch {
      return null;
    }
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function readTarget(data: Record<string, unknown>): AgentNotificationTarget | null {
  const { serverId, agentId } = data;
  if (typeof serverId !== "string" || typeof agentId !== "string") return null;
  if (!serverId || !agentId) return null;
  return { serverId, agentId };
}

/**
 * Reads the daemon's "agent attention cleared" silent push from a background task payload.
 * Expo hands the push data over as `dataString` or `body` (a JSON string on Android, an object on
 * iOS), depending on platform and app state.
 */
export function parseAttentionClearedPush(payload: unknown): AgentNotificationTarget | null {
  const root = asRecord(payload);
  const data = asRecord(root?.data);
  if (!data) return null;
  for (const candidate of [data.dataString, data.body, data]) {
    const record = asRecord(candidate);
    if (record?.kind === AGENT_ATTENTION_CLEARED_PUSH_KIND) return readTarget(record);
  }
  return null;
}

export function isAttentionClearedData(data: unknown): boolean {
  return asRecord(data)?.kind === AGENT_ATTENTION_CLEARED_PUSH_KIND;
}

/**
 * Whether a shown notification is the daemon's attention push for this agent. Plugin
 * notifications that name the agent stay: they report something else.
 */
export function isAgentAttentionNotification(
  data: unknown,
  target: AgentNotificationTarget,
): boolean {
  const record = asRecord(data);
  if (!record || typeof record.reason !== "string" || "pluginId" in record) return false;
  const shown = readTarget(record);
  return shown?.serverId === target.serverId && shown.agentId === target.agentId;
}

interface AgentNeed {
  requiresAttention?: boolean;
  pendingPermissions: readonly unknown[];
}

function needsUser(agent: AgentNeed): boolean {
  return agent.requiresAttention === true || agent.pendingPermissions.length > 0;
}

/**
 * Agents seen going from needing the user to not needing them between two snapshots. Only a
 * transition counts: a snapshot loaded after a cold start says nothing about notifications
 * pushed since the agent was last read. An agent missing from `next` is skipped: a reconnect can
 * empty the store, and the daemon sends its own removal push for agents it removed.
 */
export function agentsNoLongerNeedingUser(
  previous: ReadonlyMap<string, AgentNeed>,
  next: ReadonlyMap<string, AgentNeed>,
): string[] {
  const settled: string[] = [];
  for (const [agentId, agent] of next) {
    const before = previous.get(agentId);
    if (before && needsUser(before) && !needsUser(agent)) settled.push(agentId);
  }
  return settled;
}
