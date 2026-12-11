import { describe, expect, it } from "vitest";
import { resolveForkArchiveTarget } from "./archive-target";
import type { ForkSource } from "./fork-host";

const SOURCE: ForkSource = {
  serverId: "work-box",
  agentId: "agent-1",
  workspaceId: "ws-1",
  cwd: "/home/me/shop-api",
  provider: "claude",
  model: "claude-opus-5-5",
};

describe("resolveForkArchiveTarget", () => {
  it("archives the source workspace once the fork starts elsewhere", () => {
    expect(resolveForkArchiveTarget(SOURCE, { serverId: "laptop", workspaceId: "ws-1" })).toEqual({
      kind: "workspace",
      workspace: { serverId: "work-box", workspaceId: "ws-1" },
    });
    expect(resolveForkArchiveTarget(SOURCE, { serverId: "work-box", workspaceId: "ws-2" })).toEqual(
      { kind: "workspace", workspace: { serverId: "work-box", workspaceId: "ws-1" } },
    );
  });

  it("archives only the agent when the source has no workspace", () => {
    expect(
      resolveForkArchiveTarget(
        { ...SOURCE, workspaceId: null },
        { serverId: "work-box", workspaceId: "ws-2" },
      ),
    ).toEqual({ kind: "agent", serverId: "work-box", agentId: "agent-1" });
  });

  it("leaves the workspace alone when the fork landed in it", () => {
    expect(
      resolveForkArchiveTarget(SOURCE, { serverId: "work-box", workspaceId: "ws-1" }),
    ).toBeNull();
  });
});
