import { describe, expect, it } from "vitest";
import {
  createAttentionTracker,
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

function shown(data: unknown, identifier = "push-1") {
  return { identifier, data };
}

describe("isAgentAttentionNotification", () => {
  it("matches the agent's attention push on the same host only", () => {
    expect(isAgentAttentionNotification(shown({ ...TARGET, reason: "finished" }), TARGET)).toBe(
      true,
    );
    expect(
      isAgentAttentionNotification(
        shown({ serverId: "other", agentId: "agent-1", reason: "finished" }),
        TARGET,
      ),
    ).toBe(false);
    expect(
      isAgentAttentionNotification(
        shown({ serverId: "srv", agentId: "agent-2", reason: "error" }),
        TARGET,
      ),
    ).toBe(false);
  });

  it("matches an Android notification Firebase drew by its tag", () => {
    const foreign = (tag: string) =>
      shown(
        { "android.title": "Agent finished" },
        `expo-notifications://foreign_notifications?tag=${encodeURIComponent(tag)}&id=0`,
      );
    expect(isAgentAttentionNotification(foreign("paseo-agent:srv:agent-1"), TARGET)).toBe(true);
    expect(isAgentAttentionNotification(foreign("paseo-agent:srv:agent-2"), TARGET)).toBe(false);
    expect(isAgentAttentionNotification(foreign("FCM-Notification:123"), TARGET)).toBe(false);
  });

  it("keeps plugin notifications that name the agent", () => {
    expect(
      isAgentAttentionNotification(
        shown({ ...TARGET, reason: "x", pluginId: "paseo-asks" }),
        TARGET,
      ),
    ).toBe(false);
  });
});

describe("createAttentionTracker", () => {
  const unread = { status: "idle", requiresAttention: true, pendingPermissions: [] } as const;
  const read = { status: "idle", requiresAttention: false, pendingPermissions: [] } as const;
  const running = { status: "running", requiresAttention: false, pendingPermissions: [] } as const;
  const asking = { status: "running", requiresAttention: false, pendingPermissions: [{}] } as const;

  it("reports an agent once the user read it", () => {
    const tracker = createAttentionTracker();
    expect(tracker.update(new Map([["a", unread]]))).toEqual([]);
    expect(tracker.update(new Map([["a", read]]))).toEqual(["a"]);
    expect(tracker.update(new Map([["a", read]]))).toEqual([]);
  });

  it("reports an answered prompt while the turn still runs", () => {
    const tracker = createAttentionTracker();
    tracker.update(new Map([["a", asking]]));
    expect(tracker.update(new Map([["a", running]]))).toEqual(["a"]);
  });

  it("keeps an unread agent through a quiet turn", () => {
    const tracker = createAttentionTracker();
    tracker.update(new Map([["a", unread]]));
    expect(tracker.update(new Map([["a", running]]))).toEqual([]);
    expect(tracker.update(new Map([["a", unread]]))).toEqual([]);
  });

  it("reports a reply once its turn ends", () => {
    const tracker = createAttentionTracker();
    tracker.update(new Map([["a", unread]]));
    expect(tracker.update(new Map([["a", running]]))).toEqual([]);
    expect(tracker.update(new Map([["a", read]]))).toEqual(["a"]);
  });

  it("ignores agents first seen settled or missing from a snapshot", () => {
    const tracker = createAttentionTracker();
    expect(tracker.update(new Map([["a", read]]))).toEqual([]);
    tracker.update(new Map([["b", unread]]));
    expect(tracker.update(new Map())).toEqual([]);
  });
});
