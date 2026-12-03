import { describe, expect, it } from "vitest";
import { archiveMovedSource, type MovedSourceArchiver } from "./archive-source";
import type { ContinueSource } from "./form-model";

const SOURCE: ContinueSource = {
  intent: "move",
  serverId: "work-box",
  hostLabel: "work-box",
  agentId: "agent-1",
  workspaceId: "ws-1",
  cwd: "/home/me/shop-api",
  provider: "claude",
  model: "opus",
  projectKey: "remote:github.com/acme/shop-api",
  boundary: { messageId: "msg-7", cursor: null },
  context: "history",
  contextTitle: "Chat history",
};

function recordingArchiver(): { archiver: MovedSourceArchiver; calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    archiver: {
      archiveWorkspace: async (workspace) => {
        calls.push(`workspace:${workspace.serverId}/${workspace.workspaceId}`);
      },
      archiveAgent: async (agentId) => {
        calls.push(`agent:${agentId}`);
      },
    },
  };
}

describe("archiveMovedSource", () => {
  it("archives the source workspace after a move", async () => {
    const { archiver, calls } = recordingArchiver();
    await archiveMovedSource(SOURCE, archiver);
    expect(calls).toEqual(["workspace:work-box/ws-1"]);
  });

  it("archives only the agent when the source has no workspace", async () => {
    const { archiver, calls } = recordingArchiver();
    await archiveMovedSource({ ...SOURCE, workspaceId: null }, archiver);
    expect(calls).toEqual(["agent:agent-1"]);
  });

  it("leaves the source alone after a fork", async () => {
    const { archiver, calls } = recordingArchiver();
    await archiveMovedSource({ ...SOURCE, intent: "fork" }, archiver);
    expect(calls).toEqual([]);
  });
});
