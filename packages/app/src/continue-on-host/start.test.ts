import { describe, expect, it } from "vitest";
import type { ContinueStartTarget } from "./start";
import { buildContinueWorkspaceOptions } from "./start";

const TARGET: ContinueStartTarget = {
  source: {
    serverId: "work-box",
    hostLabel: "work-box",
    agentId: "agent-1",
    cwd: "/home/me/shop-api",
    provider: "claude",
    model: "opus",
    projectKey: "remote:github.com/acme/shop-api",
    boundary: { messageId: "msg-7", cursor: null },
    context: "original history",
    contextTitle: "Chat history",
  },
  attempt: 0,
  project: {
    projectId: "prj-1",
    projectKey: "remote:github.com/acme/shop-api",
    label: "shop-api",
    rootPath: "/Users/me/src/shop-api",
    isGit: true,
  },
  where: "worktree",
  agent: { provider: "claude", model: "opus" },
  context: "edited history",
};

describe("buildContinueWorkspaceOptions", () => {
  it("gives the new agent exactly the edited context, the images and no mode", () => {
    const images = [{ data: "aGk=", mimeType: "image/png" }];
    const options = buildContinueWorkspaceOptions({ target: TARGET, images });
    const history = {
      type: "text",
      mimeType: "text/plain",
      contextKind: "chat_history",
      title: "Chat history",
      text: "edited history",
    };
    expect(options).toEqual({
      idempotencyKey: "continue-on-host:work-box:agent-1:message:msg-7:0",
      source: { kind: "worktree", cwd: "/Users/me/src/shop-api", projectId: "prj-1" },
      firstAgentContext: { attachments: [history] },
      agent: {
        config: { provider: "claude", cwd: "/Users/me/src/shop-api", model: "opus" },
        attachments: [history],
        images,
      },
    });
    expect(options.agent?.config).not.toHaveProperty("modeId");
  });

  it("opens the project's main folder for Main checkout", () => {
    const options = buildContinueWorkspaceOptions({
      target: { ...TARGET, where: "main" },
      images: [],
    });
    expect(options.source).toEqual({
      kind: "directory",
      path: "/Users/me/src/shop-api",
      projectId: "prj-1",
    });
    expect(options.agent).not.toHaveProperty("images");
  });

  it("sends an agent's briefing as the new agent's prompt under the suggestion's key", () => {
    const options = buildContinueWorkspaceOptions({
      target: {
        ...TARGET,
        source: { ...TARGET.source, suggestion: { id: "sug_1", hints: null } },
        context: "Profile the nightly import on the GPU box.",
      },
      images: [],
    });
    expect(options).toEqual({
      idempotencyKey: "continue-on-host:work-box:agent-1:suggestion:sug_1:0",
      source: { kind: "worktree", cwd: "/Users/me/src/shop-api", projectId: "prj-1" },
      firstAgentContext: { prompt: "Profile the nightly import on the GPU box.", attachments: [] },
      agent: {
        config: { provider: "claude", cwd: "/Users/me/src/shop-api", model: "opus" },
        initialPrompt: "Profile the nightly import on the GPU box.",
      },
    });
  });
});
