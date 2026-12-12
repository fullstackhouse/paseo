import type pino from "pino";
import {
  type AgentAttentionReason,
  buildAgentAttentionClearedPushData,
  isAgentAttentionSettled,
} from "@getpaseo/protocol/agent-attention-notification";

import type { AgentManagerEvent, ManagedAgent } from "../agent/agent-manager.js";
import type { PushNotificationSender } from "./index.js";

type AgentNeed = Pick<ManagedAgent, "attention" | "pendingPermissions" | "lifecycle">;

interface AttentionPushDismissalOptions {
  serverId: string;
  sender: PushNotificationSender;
  logger: pino.Logger;
}

function isSettled(agent: AgentNeed, notifiedFor: AgentAttentionReason): boolean {
  return isAgentAttentionSettled(
    {
      lifecycle: agent.lifecycle,
      requiresAttention: agent.attention.requiresAttention,
      pendingPermissionCount: agent.pendingPermissions.size,
    },
    notifiedFor,
  );
}

/**
 * Takes back attention pushes once the user dealt with the agent on any client: when the agent is
 * read, answered, replied to or removed, phones get a silent push that removes that agent's
 * notifications. Only agents this daemon pushed about since it started are tracked; a running app
 * also removes them when it sees the agent read.
 */
export function createAttentionPushDismissal(options: AttentionPushDismissalOptions) {
  // Per agent, why it was last pushed about.
  const pushed = new Map<string, AgentAttentionReason>();

  function dismiss(agentId: string): void {
    pushed.delete(agentId);
    const data = buildAgentAttentionClearedPushData({ serverId: options.serverId, agentId });
    void options.sender.send({ silent: true, data }).catch((err) => {
      options.logger.warn({ err, agentId }, "Failed to send notification removal push");
    });
  }

  return {
    recordPushed(agentId: string, reason: AgentAttentionReason): void {
      pushed.set(agentId, reason);
    },
    observe(event: AgentManagerEvent): void {
      if (event.type === "agent_state") {
        const reason = pushed.get(event.agent.id);
        if (reason && isSettled(event.agent, reason)) dismiss(event.agent.id);
      } else if (event.type === "agent_removed") {
        if (pushed.has(event.agentId)) dismiss(event.agentId);
      }
    },
  };
}

export type AttentionPushDismissal = ReturnType<typeof createAttentionPushDismissal>;
