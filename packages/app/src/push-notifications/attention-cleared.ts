import {
  AGENT_ATTENTION_CLEARED_PUSH_KIND,
  type AgentAttentionReason,
  agentAttentionNotificationTag,
  isAgentAttentionSettled,
  pluginNotificationTag,
} from "@getpaseo/protocol/agent-attention-notification";
import type { AgentLifecycleStatus } from "@getpaseo/protocol/agent-lifecycle";

export const ATTENTION_CLEARED_TASK = "paseo-agent-attention-cleared";

export interface AgentNotificationTarget {
  serverId: string;
  agentId: string;
}

export interface PluginNotificationTarget {
  serverId: string;
  pluginId: string;
  notificationId: string;
}

export type RemovalTarget = AgentNotificationTarget | PluginNotificationTarget;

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

function readPluginTarget(data: Record<string, unknown>): PluginNotificationTarget | null {
  const { serverId, pluginId, notificationId } = data;
  if (typeof serverId !== "string" || typeof pluginId !== "string") return null;
  if (typeof notificationId !== "string") return null;
  if (!serverId || !pluginId || !notificationId) return null;
  return { serverId, pluginId, notificationId };
}

/**
 * Reads the daemon's silent removal push, for an agent or for one plugin notification, from a background task payload.
 * Expo hands the push data over as `dataString` or `body` (a JSON string on Android, an object on
 * iOS), depending on platform and app state.
 */
export function parseAttentionClearedPush(payload: unknown): RemovalTarget | null {
  const root = asRecord(payload);
  const data = asRecord(root?.data);
  if (!data) return null;
  for (const candidate of [data.dataString, data.body, data]) {
    const record = asRecord(candidate);
    if (record?.kind === AGENT_ATTENTION_CLEARED_PUSH_KIND)
      return readPluginTarget(record) ?? readTarget(record);
  }
  return null;
}

export function isAttentionClearedData(data: unknown): boolean {
  return asRecord(data)?.kind === AGENT_ATTENTION_CLEARED_PUSH_KIND;
}

export interface ShownNotification {
  identifier: string;
  data: unknown;
}

// Expo reports a notification Firebase drew (an Android push that arrived in the background) as
// `expo-notifications://foreign_notifications?tag=<tag>&id=<id>`, without the push data.
function readForeignTag(identifier: string): string | null {
  if (!identifier.startsWith("expo-notifications://foreign_notifications?")) return null;
  const match = /[?&]tag=([^&]*)/.exec(identifier);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1].replace(/\+/g, " "));
  } catch {
    return null;
  }
}

/**
 * Whether a shown notification is the daemon's attention push for this agent: by its data, or on
 * Android by its tag when Firebase drew it. Plugin notifications that name the agent stay: they
 * report something else.
 */
export function isAgentAttentionNotification(
  notification: ShownNotification,
  target: AgentNotificationTarget,
): boolean {
  if (readForeignTag(notification.identifier) === agentAttentionNotificationTag(target))
    return true;
  const record = asRecord(notification.data);
  if (!record || typeof record.reason !== "string" || "pluginId" in record) return false;
  const shown = readTarget(record);
  return shown?.serverId === target.serverId && shown.agentId === target.agentId;
}

function isPluginNotification(
  notification: ShownNotification,
  target: PluginNotificationTarget,
): boolean {
  if (readForeignTag(notification.identifier) === pluginNotificationTag(target)) return true;
  const record = asRecord(notification.data);
  const shown = record && readPluginTarget(record);
  return (
    shown?.serverId === target.serverId &&
    shown.pluginId === target.pluginId &&
    shown.notificationId === target.notificationId
  );
}

/** Whether a removal of `target` takes this shown notification away. */
export function isRemovedBy(notification: ShownNotification, target: RemovalTarget): boolean {
  return "pluginId" in target
    ? isPluginNotification(notification, target)
    : isAgentAttentionNotification(notification, target);
}

interface AgentSnapshot {
  status: AgentLifecycleStatus;
  requiresAttention?: boolean;
  pendingPermissions: readonly unknown[];
}

/**
 * Tracks the agents this app has seen needing the user, and reports each one once the user dealt
 * with it, by the same rule the daemon uses for its removal push. An agent first seen already
 * settled (say, loaded after a cold start) reports nothing: that snapshot can't tell an old read
 * from a newer push. An agent missing from a snapshot is skipped, since a reconnect can empty the
 * store; the daemon sends its own removal push for agents it removed.
 */
export function createAttentionTracker() {
  const needing = new Map<string, AgentAttentionReason>();
  return {
    update(agents: ReadonlyMap<string, AgentSnapshot>): string[] {
      const settled: string[] = [];
      for (const [agentId, agent] of agents) {
        const state = {
          lifecycle: agent.status,
          requiresAttention: agent.requiresAttention === true,
          pendingPermissionCount: agent.pendingPermissions.length,
        };
        if (state.pendingPermissionCount > 0) needing.set(agentId, "permission");
        else if (state.requiresAttention) needing.set(agentId, "finished");
        const reason = needing.get(agentId);
        if (reason && isAgentAttentionSettled(state, reason)) {
          needing.delete(agentId);
          settled.push(agentId);
        }
      }
      return settled;
    },
  };
}
