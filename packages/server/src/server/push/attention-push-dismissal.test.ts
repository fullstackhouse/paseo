import type pino from "pino";
import { describe, expect, test } from "vitest";

import type { AgentManagerEvent, ManagedAgent } from "../agent/agent-manager.js";
import { createAttentionPushDismissal } from "./attention-push-dismissal.js";
import type { PushPayload } from "./index.js";

const REMOVAL = {
  silent: true,
  data: { kind: "agent_attention_cleared", serverId: "srv", agentId: "agent-1" },
};

function createLogger(): pino.Logger {
  const logger = { child: () => logger, warn: () => undefined };
  return logger as unknown as pino.Logger;
}

function agentState(input: {
  unread: boolean;
  running?: boolean;
  pendingPermissions?: number;
}): AgentManagerEvent {
  const agent = {
    id: "agent-1",
    lifecycle: input.running ? "running" : "idle",
    attention: input.unread
      ? { requiresAttention: true, attentionReason: "finished", attentionTimestamp: new Date() }
      : { requiresAttention: false },
    pendingPermissions: new Map(
      Array.from({ length: input.pendingPermissions ?? 0 }, (_, i) => [`p${i}`, {}]),
    ),
  };
  return { type: "agent_state", agent: agent as unknown as ManagedAgent };
}

function setup() {
  const sent: PushPayload[] = [];
  const dismissal = createAttentionPushDismissal({
    serverId: "srv",
    sender: { send: async (payload) => void sent.push(payload) },
    logger: createLogger(),
  });
  return { sent, dismissal };
}

describe("attention push dismissal", () => {
  test("reading a pushed agent on any client sends one silent removal push", () => {
    const { sent, dismissal } = setup();
    dismissal.recordPushed("agent-1", "finished");

    dismissal.observe(agentState({ unread: true }));
    expect(sent).toEqual([]);

    dismissal.observe(agentState({ unread: false }));
    dismissal.observe(agentState({ unread: false }));
    expect(sent).toEqual([REMOVAL]);
  });

  test("a quiet turn keeps the push of an agent that stays unread", () => {
    const { sent, dismissal } = setup();
    dismissal.recordPushed("agent-1", "finished");

    dismissal.observe(agentState({ unread: false, running: true }));
    dismissal.observe(agentState({ unread: true }));
    expect(sent).toEqual([]);
  });

  test("a reply removes the push once its turn ends", () => {
    const { sent, dismissal } = setup();
    dismissal.recordPushed("agent-1", "finished");

    dismissal.observe(agentState({ unread: false, running: true }));
    expect(sent).toEqual([]);
    dismissal.observe(agentState({ unread: false }));
    expect(sent).toEqual([REMOVAL]);
  });

  test("a permission push is removed once the prompt is answered", () => {
    const { sent, dismissal } = setup();
    dismissal.recordPushed("agent-1", "permission");

    dismissal.observe(agentState({ unread: false, running: true, pendingPermissions: 1 }));
    expect(sent).toEqual([]);

    dismissal.observe(agentState({ unread: false, running: true }));
    expect(sent).toEqual([REMOVAL]);
  });

  test("agents never pushed about send nothing", () => {
    const { sent, dismissal } = setup();
    dismissal.observe(agentState({ unread: false }));
    dismissal.observe({ type: "agent_removed", agentId: "agent-1", internal: false });
    expect(sent).toEqual([]);
  });

  test("removing a pushed agent removes its notifications", () => {
    const { sent, dismissal } = setup();
    dismissal.recordPushed("agent-1", "finished");
    dismissal.observe({ type: "agent_removed", agentId: "agent-1", internal: false });
    expect(sent).toEqual([REMOVAL]);
  });
});
