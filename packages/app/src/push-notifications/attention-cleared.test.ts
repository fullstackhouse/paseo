import { describe, expect, it } from "vitest";
import {
  agentsNoLongerNeedingUser,
  isAgentAttentionNotification,
  parseAttentionClearedPush,
} from "./attention-cleared";

const PUSH = { kind: "agent_attention_cleared", serverId: "srv", agentId: "agent-1" };
const TARGET = { serverId: "srv", agentId: "agent-1" };

describe("parseAttentionClearedPush", () => {
  it("reads the push from each shape Expo delivers it in", () => {
    expect(parseAttentionClearedPush({ data: { dataString: JSON.stringify(PUSH) } })).toEqual(
      TARGET,
    );
    expect(parseAttentionClearedPush({ data: { body: JSON.stringify(PUSH) } })).toEqual(TARGET);
    expect(parseAttentionClearedPush({ data: { body: PUSH } })).toEqual(TARGET);
    expect(parseAttentionClearedPush({ data: PUSH })).toEqual(TARGET);
  });

  it("ignores other pushes and notification taps", () => {
    const attention = { serverId: "srv", agentId: "agent-1", reason: "finished" };
    expect(parseAttentionClearedPush({ data: { body: JSON.stringify(attention) } })).toBeNull();
    expect(parseAttentionClearedPush({ data: { body: "not json" } })).toBeNull();
    expect(parseAttentionClearedPush({ notification: {}, actionIdentifier: "default" })).toBeNull();
  });
});

describe("isAgentAttentionNotification", () => {
  it("matches the agent's attention push on the same host only", () => {
    expect(isAgentAttentionNotification({ ...TARGET, reason: "finished" }, TARGET)).toBe(true);
    expect(
      isAgentAttentionNotification(
        { serverId: "other", agentId: "agent-1", reason: "finished" },
        TARGET,
      ),
    ).toBe(false);
    expect(
      isAgentAttentionNotification(
        { serverId: "srv", agentId: "agent-2", reason: "error" },
        TARGET,
      ),
    ).toBe(false);
  });

  it("keeps plugin notifications that name the agent", () => {
    expect(
      isAgentAttentionNotification({ ...TARGET, reason: "x", pluginId: "paseo-asks" }, TARGET),
    ).toBe(false);
  });
});

describe("agentsNoLongerNeedingUser", () => {
  const unread = { requiresAttention: true, pendingPermissions: [] };
  const asking = { requiresAttention: false, pendingPermissions: [{}] };
  const read = { requiresAttention: false, pendingPermissions: [] };

  it("reports agents read or answered since the last snapshot", () => {
    const previous = new Map([
      ["a", unread],
      ["b", asking],
      ["c", unread],
    ]);
    const next = new Map([
      ["a", read],
      ["b", read],
      ["c", unread],
    ]);
    expect(agentsNoLongerNeedingUser(previous, next)).toEqual(["a", "b"]);
  });

  it("ignores agents it has not seen needing the user", () => {
    expect(agentsNoLongerNeedingUser(new Map(), new Map([["a", read]]))).toEqual([]);
    expect(agentsNoLongerNeedingUser(new Map([["a", read]]), new Map([["a", read]]))).toEqual([]);
    expect(agentsNoLongerNeedingUser(new Map([["a", unread]]), new Map())).toEqual([]);
  });
});
