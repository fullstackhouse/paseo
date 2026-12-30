import type { AgentLifecycleStatus } from "./agent-lifecycle.js";

const NOTIFICATION_PREVIEW_LIMIT = 220;
const NOTIFICATION_TITLE_LIMIT = 80;

export type AgentAttentionReason = "finished" | "error" | "permission";

export interface AgentAttentionNotificationData {
  [key: string]: unknown;
  serverId: string;
  workspaceId?: string;
  agentId: string;
  reason: AgentAttentionReason;
}

export interface AgentAttentionNotificationPayload {
  title: string;
  body: string;
  data: AgentAttentionNotificationData;
}

interface BuildAgentAttentionNotificationPayloadInput {
  reason: AgentAttentionReason;
  serverId: string;
  workspaceId: string;
  agentId: string;
  /** The conversation title; when set it heads the notification instead of the generic reason. */
  agentTitle?: string | null;
  assistantMessage?: string | null;
  permissionRequest?: NotificationPermissionRequest | null;
}

export interface NotificationPermissionRequest {
  id: string;
  provider: string;
  name: string;
  kind: "tool" | "plan" | "question" | "mode" | "other";
  title?: string;
  description?: string;
  input?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
}

export type AssistantTimelineItem =
  | { type: "assistant_message"; text: string }
  | { type: string; text?: string };

const normalizeNotificationText = (text: string): string => text.replace(/\s+/g, " ").trim();

const truncateNotificationText = (text: string, limit: number): string => {
  if (text.length <= limit) {
    return text;
  }
  const trimmed = text.slice(0, Math.max(0, limit - 3)).trimEnd();
  return trimmed.length > 0 ? `${trimmed}...` : text.slice(0, limit);
};

const stripMarkdownToText = (markdown: string): string => {
  let text = markdown.replace(/\r\n/g, "\n");

  // Strip fenced code markers but keep the code content itself.
  text = text.replace(/^\s*```[^\n]*$/gm, "");
  text = text.replace(/^\s*~~~[^\n]*$/gm, "");

  // Structural prefixes.
  text = text.replace(/^\s{0,3}#{1,6}\s+/gm, "");
  text = text.replace(/^\s{0,3}>+\s?/gm, "");
  text = text.replace(/^\s{0,3}(?:[*+-]|\d+\.)\s+/gm, "");
  text = text.replace(/^\s{0,3}(?:[-*_]\s*){3,}$/gm, "");

  // Inline markdown markers.
  text = text.replace(/`([^`]+)`/g, "$1");
  text = text.replace(/\*\*([^*]+)\*\*/g, "$1");
  text = text.replace(/__([^_]+)__/g, "$1");
  text = text.replace(/\*([^*\n]+)\*/g, "$1");
  // Keep underscores between word characters, even inside emphasis.
  text = text.replace(
    /(?<![\p{L}\p{N}_])_((?:[^_\n]|(?<=[\p{L}\p{N}])_+(?=[\p{L}\p{N}]))+)_(?![\p{L}\p{N}_])/gu,
    "$1",
  );
  text = text.replace(/~~([^~]+)~~/g, "$1");

  // Keep link brackets in place until emphasis inside labels has been removed.
  text = text.replace(/!\[([^\]]*)\]\((?:[^()\\]|\\.)*\)/g, "$1");
  text = text.replace(/\[([^\]]+)\]\((?:[^()\\]|\\.)*\)/g, "$1");

  // Angle-bracketed URL autolinks.
  text = text.replace(/<([^>\n]+)>/g, "$1");

  return text;
};

const buildNotificationPreview = (text: string | null | undefined): string | null => {
  if (!text) {
    return null;
  }

  const normalized = normalizeNotificationText(stripMarkdownToText(text));
  if (!normalized) {
    return null;
  }

  return truncateNotificationText(normalized, NOTIFICATION_PREVIEW_LIMIT);
};

const safeStringify = (value: unknown): string | null => {
  try {
    return JSON.stringify(value);
  } catch {
    return null;
  }
};

const buildPermissionDetails = (
  request: NotificationPermissionRequest | null | undefined,
): string | null => {
  if (!request) {
    return null;
  }

  const title = request.title?.trim();
  const description = request.description?.trim();
  const details: string[] = [];

  if (title) {
    details.push(title);
  } else if (description && request.input) {
    const inputPreview = safeStringify(request.input);
    if (inputPreview) {
      details.push(inputPreview);
    }
  }
  if (description && description !== title) {
    details.push(description);
  }
  if (details.length > 0) {
    return details.join(" - ");
  }

  const inputPreview = request.input ? safeStringify(request.input) : null;
  if (inputPreview) {
    return inputPreview;
  }

  const metadataPreview = request.metadata ? safeStringify(request.metadata) : null;
  if (metadataPreview) {
    return metadataPreview;
  }

  return request.name?.trim() || request.kind;
};

export function findLatestAssistantMessageFromTimeline(
  timeline: readonly AssistantTimelineItem[],
): string | null {
  // Providers may stream assistant content in consecutive chunks.
  const chunks: string[] = [];
  for (let i = timeline.length - 1; i >= 0; i -= 1) {
    const item = timeline[i];
    if (item.type !== "assistant_message" || typeof item.text !== "string") {
      if (chunks.length > 0) {
        break;
      }
      continue;
    }
    chunks.push(item.text);
  }

  if (chunks.length === 0) {
    return null;
  }

  return chunks.toReversed().join("");
}

export function findLatestPermissionRequest(
  pendingPermissions: ReadonlyMap<string, NotificationPermissionRequest>,
): NotificationPermissionRequest | null {
  let latest: NotificationPermissionRequest | null = null;
  for (const request of pendingPermissions.values()) {
    latest = request;
  }
  return latest;
}

export function resolveAgentAttentionTitle(reason: AgentAttentionReason): string {
  if (reason === "permission") return "Agent needs permission";
  if (reason === "error") return "Agent needs attention";
  return "Agent finished";
}

function resolveAgentAttentionPreview(
  input: BuildAgentAttentionNotificationPayloadInput,
): string | null {
  if (input.reason === "finished") {
    return buildNotificationPreview(input.assistantMessage);
  }
  if (input.reason === "permission") {
    return buildNotificationPreview(buildPermissionDetails(input.permissionRequest));
  }
  return null;
}

function resolveAgentAttentionFallbackBody(reason: AgentAttentionReason): string {
  if (reason === "permission") return "Permission requested.";
  if (reason === "error") return "Encountered an error.";
  return "Finished working.";
}

export function buildAgentAttentionNotificationPayload(
  input: BuildAgentAttentionNotificationPayloadInput,
): AgentAttentionNotificationPayload {
  const agentTitle = input.agentTitle ? normalizeNotificationText(input.agentTitle) : "";
  const preview = resolveAgentAttentionPreview(input);
  let title = resolveAgentAttentionTitle(input.reason);
  let body = preview ?? resolveAgentAttentionFallbackBody(input.reason);
  if (agentTitle) {
    title = truncateNotificationText(agentTitle, NOTIFICATION_TITLE_LIMIT);
    // The reason no longer shows in the title, so a permission request says so in the body.
    if (input.reason === "permission" && preview) body = `Needs permission: ${preview}`;
  }

  return {
    title,
    body,
    data: {
      serverId: input.serverId,
      workspaceId: input.workspaceId,
      agentId: input.agentId,
      reason: input.reason,
    },
  };
}

/**
 * Data of the silent push a daemon sends once an agent it pushed about no longer needs the user,
 * so the phone can remove that agent's notifications. It carries no title or body.
 */
export const AGENT_ATTENTION_CLEARED_PUSH_KIND = "agent_attention_cleared";

export interface AgentAttentionClearedPushData {
  [key: string]: unknown;
  kind: typeof AGENT_ATTENTION_CLEARED_PUSH_KIND;
  serverId: string;
  agentId: string;
}

/**
 * Android tag of an agent's attention push. Firebase draws a push that arrives in the background
 * without its data, so the tag is how the app finds that agent's notifications to remove them. A
 * newer push for the agent replaces the shown one.
 */
export function agentAttentionNotificationTag(input: {
  serverId: string;
  agentId: string;
}): string {
  return `paseo-agent:${input.serverId}:${input.agentId}`;
}

export interface AgentAttentionState {
  lifecycle: AgentLifecycleStatus;
  requiresAttention: boolean;
  pendingPermissionCount: number;
}

/**
 * Whether the user dealt with an agent they were notified about: read it, answered its prompt,
 * replied, or it was removed. A turn's start clears unread state and a quiet turn puts it back,
 * so an unread notification waits for the turn to end; an answered prompt does not.
 */
export function isAgentAttentionSettled(
  agent: AgentAttentionState,
  notifiedFor: AgentAttentionReason,
): boolean {
  if (agent.requiresAttention || agent.pendingPermissionCount > 0) return false;
  return notifiedFor === "permission" || agent.lifecycle !== "running";
}

/**
 * Data of the silent push that removes a notification its plugin withdrew. It shares the agent
 * push's kind because app builds that know only that kind keep it off the screen and, finding no
 * `agentId`, do nothing; an unknown kind would show them an empty notification.
 */
export interface PluginNotificationWithdrawnPushData {
  [key: string]: unknown;
  kind: typeof AGENT_ATTENTION_CLEARED_PUSH_KIND;
  serverId: string;
  pluginId: string;
  notificationId: string;
}

export function buildPluginNotificationWithdrawnPushData(input: {
  serverId: string;
  pluginId: string;
  notificationId: string;
}): PluginNotificationWithdrawnPushData {
  return {
    kind: AGENT_ATTENTION_CLEARED_PUSH_KIND,
    serverId: input.serverId,
    pluginId: input.pluginId,
    notificationId: input.notificationId,
  };
}

/** Android tag of a plugin's push, for the same reason as `agentAttentionNotificationTag`. */
export function pluginNotificationTag(input: {
  serverId: string;
  pluginId: string;
  notificationId: string;
}): string {
  return `paseo-plugin:${input.serverId}:${input.pluginId}:${input.notificationId}`;
}

export function buildAgentAttentionClearedPushData(input: {
  serverId: string;
  agentId: string;
}): AgentAttentionClearedPushData {
  return {
    kind: AGENT_ATTENTION_CLEARED_PUSH_KIND,
    serverId: input.serverId,
    agentId: input.agentId,
  };
}
