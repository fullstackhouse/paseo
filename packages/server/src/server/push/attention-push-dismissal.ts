import type pino from "pino";
import { buildAgentAttentionClearedPushData } from "@getpaseo/protocol/agent-attention-notification";

import type { AgentManagerEvent, ManagedAgent } from "../agent/agent-manager.js";
import type { PushNotificationSender } from "./index.js";

type AgentNeed = Pick<ManagedAgent, "attention" | "pendingPermissions">;

// A finish or error leaves the agent unread; a permission prompt leaves it waiting on an answer.
function needsUser(agent: AgentNeed): boolean {
  return agent.attention.requiresAttention || agent.pendingPermissions.size > 0;
}

/**
 * Takes back attention pushes once the user dealt with the agent on any client: when the agent is
 * read, answered, given a new turn or removed, every device gets a silent push that removes that
 * agent's notifications. Only agents this daemon pushed about since it started are tracked; the
 * app also clears stale notifications when it opens.
 */
export function createAttentionPushDismissal(options: {
  serverId: string;
  sender: PushNotificationSender;
  logger: pino.Logger;
}) {
  const pushed = new Set<string>();

  function dismiss(agentId: string): void {
    pushed.delete(agentId);
    const data = buildAgentAttentionClearedPushData({ serverId: options.serverId, agentId });
    void options.sender.send({ silent: true, data }).catch((err) => {
      options.logger.warn({ err, agentId }, "Failed to send notification removal push");
    });
  }

  return {
    /** Call after sending an attention push. `agent` is its current state, if still loaded. */
    recordPushed(agentId: string, agent: AgentNeed | null | undefined): void {
      pushed.add(agentId);
      // The user can deal with the agent while the push is being prepared.
      if (agent && !needsUser(agent)) dismiss(agentId);
    },
    observe(event: AgentManagerEvent): void {
      if (event.type === "agent_state") {
        if (pushed.has(event.agent.id) && !needsUser(event.agent)) dismiss(event.agent.id);
      } else if (event.type === "agent_removed") {
        if (pushed.has(event.agentId)) dismiss(event.agentId);
      }
    },
  };
}

export type AttentionPushDismissal = ReturnType<typeof createAttentionPushDismissal>;
