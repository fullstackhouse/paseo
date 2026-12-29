import { describe, expect, it, test } from "vitest";
import {
  buildDeterministicWorkspaceTabId,
  normalizeWorkspaceTabTarget,
  workspaceTabTargetsEqual,
} from "./identity";
import type { WorkspaceTabTarget } from "./model";

describe("New tab identity", () => {
  it("stays outside deterministic target identity", () => {
    const target = { kind: "new_tab" } as const;

    expect(normalizeWorkspaceTabTarget(target)).toEqual(target);
    expect(workspaceTabTargetsEqual(target, target)).toBe(false);
    expect(() => buildDeterministicWorkspaceTabId(target)).toThrow(
      "New tabs do not have deterministic target identities",
    );
  });
});

describe("provider subagent tab identity", () => {
  test("normalizes and compares the parent and provider child as one tab identity", () => {
    const target = normalizeWorkspaceTabTarget({
      kind: "provider_subagent",
      parentAgentId: " parent-a ",
      subagentId: " child-a ",
    });

    expect(target).toEqual({
      kind: "provider_subagent",
      parentAgentId: "parent-a",
      subagentId: "child-a",
    });
    expect(
      target &&
        workspaceTabTargetsEqual(target, {
          kind: "provider_subagent",
          parentAgentId: "parent-a",
          subagentId: "child-a",
        }),
    ).toBe(true);
  });

  test("does not collide when parent and child ids contain separators", () => {
    const first = buildDeterministicWorkspaceTabId({
      kind: "provider_subagent",
      parentAgentId: "a_b",
      subagentId: "c",
    });
    const second = buildDeterministicWorkspaceTabId({
      kind: "provider_subagent",
      parentAgentId: "a",
      subagentId: "b_c",
    });

    expect(first).not.toBe(second);
  });
});

describe("working diff tab identity", () => {
  const target = {
    kind: "working_diff" as const,
    focusPath: "src/example.ts",
    focusRequestId: 1,
  };

  it("normalizes file focus navigation", () => {
    expect(
      normalizeWorkspaceTabTarget({
        ...target,
        focusPath: " src\\example.ts ",
      }),
    ).toEqual(target);
  });

  it("treats focus as navigation state rather than tab identity", () => {
    expect(workspaceTabTargetsEqual(target, target)).toBe(true);
    expect(workspaceTabTargetsEqual(target, { ...target, focusPath: "src/other.ts" })).toBe(false);
    expect(workspaceTabTargetsEqual(target, { ...target, focusRequestId: 2 })).toBe(false);
    const workingDiffId = buildDeterministicWorkspaceTabId(target);
    const otherFocusId = buildDeterministicWorkspaceTabId({
      ...target,
      focusPath: "src/other.ts",
    });
    const fileId = buildDeterministicWorkspaceTabId({
      kind: "file",
      path: target.focusPath,
    });

    expect(workingDiffId).toBe("working_diff");
    expect(workingDiffId).toBe(otherFocusId);
    expect(workingDiffId).not.toBe(fileId);
  });
});

describe("workspace utility panel identity", () => {
  it.each(["files", "pull_request"] as const)(
    "normalizes and deterministically keys %s",
    (kind) => {
      const target = { kind };

      expect(normalizeWorkspaceTabTarget(target)).toEqual(target);
      expect(buildDeterministicWorkspaceTabId(target)).toBe(kind);
      expect(workspaceTabTargetsEqual(target, target)).toBe(true);
    },
  );
});

describe("commit diff tab identity", () => {
  it("keys a commit diff tab by its sha", () => {
    expect(buildDeterministicWorkspaceTabId({ kind: "commit_diff", sha: "abc123" })).toBe(
      "commit_diff_abc123",
    );
  });

  it("does not collide a commit diff tab id with a file tab id", () => {
    const diffId = buildDeterministicWorkspaceTabId({ kind: "commit_diff", sha: "abc123" });
    const fileId = buildDeterministicWorkspaceTabId({
      kind: "file",
      path: "abc123",
    });
    expect(diffId).not.toBe(fileId);
  });

  it("treats two commit diff targets with the same sha as equal", () => {
    expect(
      workspaceTabTargetsEqual(
        { kind: "commit_diff", sha: "abc123" },
        { kind: "commit_diff", sha: "abc123" },
      ),
    ).toBe(true);
  });

  it("treats commit diff targets with different shas as unequal", () => {
    expect(
      workspaceTabTargetsEqual(
        { kind: "commit_diff", sha: "abc123" },
        { kind: "commit_diff", sha: "def456" },
      ),
    ).toBe(false);
  });

  it("normalizes a commit diff target", () => {
    expect(
      normalizeWorkspaceTabTarget({
        kind: "commit_diff",
        sha: "abc123",
      }),
    ).toEqual({ kind: "commit_diff", sha: "abc123" });
  });

  it("rejects a commit diff target with a blank sha", () => {
    expect(
      normalizeWorkspaceTabTarget({
        kind: "commit_diff",
        sha: "   ",
      }),
    ).toBeNull();
  });
});

describe("plugin panel tab identity", () => {
  it("normalizes exact workspace and agent context", () => {
    expect(
      normalizeWorkspaceTabTarget({
        kind: "plugin",
        pluginId: " review ",
        panelId: " details ",
        context: "agent",
        agentId: " agent-1 ",
      }),
    ).toEqual({
      kind: "plugin",
      pluginId: "review",
      panelId: "details",
      context: "agent",
      agentId: "agent-1",
    });
  });

  it("gives workspace and agent instances distinct stable ids", () => {
    const workspace = buildDeterministicWorkspaceTabId({
      kind: "plugin",
      pluginId: "review",
      panelId: "details",
      context: "workspace",
    });
    const agent = buildDeterministicWorkspaceTabId({
      kind: "plugin",
      pluginId: "review",
      panelId: "details",
      context: "agent",
      agentId: "agent-1",
    });

    expect(workspace).toBe("plugin_workspace_6_review_7_details");
    expect(agent).toBe("plugin_agent_6_review_7_details_7_agent-1");
  });

  it("preserves legacy targets without params or identityKey and distinguishes keyed targets", () => {
    const legacy = normalizeWorkspaceTabTarget({
      kind: "plugin",
      pluginId: "review",
      panelId: "details",
      context: "workspace",
    });
    expect(legacy).toEqual({
      kind: "plugin",
      pluginId: "review",
      panelId: "details",
      context: "workspace",
    });

    const pr1a = normalizeWorkspaceTabTarget({
      kind: "plugin",
      pluginId: "review",
      panelId: "pr",
      context: "workspace",
      params: { prNumber: 1, commentId: "a" },
      identityKey: "1",
    });
    const pr1b = normalizeWorkspaceTabTarget({
      kind: "plugin",
      pluginId: "review",
      panelId: "pr",
      context: "workspace",
      params: { prNumber: 1, commentId: "b" },
      identityKey: "1",
    });
    const pr2 = normalizeWorkspaceTabTarget({
      kind: "plugin",
      pluginId: "review",
      panelId: "pr",
      context: "workspace",
      params: { prNumber: 2, commentId: "a" },
      identityKey: "2",
    });

    expect(pr1a).toEqual({
      kind: "plugin",
      pluginId: "review",
      panelId: "pr",
      context: "workspace",
      params: { prNumber: 1, commentId: "a" },
      identityKey: "1",
    });
    expect(pr1a && pr1b && workspaceTabTargetsEqual(pr1a, pr1b)).toBe(false);
    expect(pr1a && pr2 && buildDeterministicWorkspaceTabId(pr1a)).not.toBe(
      pr2 && buildDeterministicWorkspaceTabId(pr2),
    );
    expect(pr1a && pr1b && buildDeterministicWorkspaceTabId(pr1a)).toBe(
      pr1b && buildDeterministicWorkspaceTabId(pr1b),
    );
  });
});

describe("composer button panel identity", () => {
  const target = {
    kind: "plugin_button",
    pluginId: "asks",
    buttonId: "pending",
    agentId: "agent-1",
  } as const;

  it("normalizes restored button identity and rejects missing identifiers", () => {
    expect(
      normalizeWorkspaceTabTarget({
        kind: "plugin_button",
        pluginId: " asks ",
        buttonId: " pending ",
        agentId: " agent-1 ",
      }),
    ).toEqual(target);
    for (const field of ["pluginId", "buttonId", "agentId"] as const) {
      expect(normalizeWorkspaceTabTarget({ ...target, [field]: " " })).toBeNull();
    }
  });

  it("reuses the same button tab and distinguishes agents, plugins, and buttons", () => {
    expect(workspaceTabTargetsEqual(target, { ...target })).toBe(true);
    expect(buildDeterministicWorkspaceTabId(target)).toBe(
      "plugin_button_4_asks_7_pending_7_agent-1",
    );
    for (const field of ["pluginId", "buttonId", "agentId"] as const) {
      const other = { ...target, [field]: "other" };
      expect(workspaceTabTargetsEqual(target, other)).toBe(false);
      expect(buildDeterministicWorkspaceTabId(other)).not.toBe(
        buildDeterministicWorkspaceTabId(target),
      );
    }
  });
});

describe("plugin screen tab identity", () => {
  const target = {
    kind: "plugin_screen",
    pluginId: "inbox",
    screenId: "review",
    params: { runId: "r1", pr: "acme/shop#2" },
  } as const;

  it("normalizes restored screen identity and rejects missing identifiers", () => {
    expect(
      normalizeWorkspaceTabTarget({ ...target, pluginId: " inbox ", screenId: " review " }),
    ).toEqual(target);
    for (const field of ["pluginId", "screenId"] as const) {
      expect(normalizeWorkspaceTabTarget({ ...target, [field]: " " })).toBeNull();
    }
  });

  it("keeps the plugin's host through a restore and drops a blank one", () => {
    expect(normalizeWorkspaceTabTarget({ ...target, serverId: " remote " })).toEqual({
      ...target,
      serverId: "remote",
    });
    expect(normalizeWorkspaceTabTarget({ ...target, serverId: " " })).toEqual(target);
  });

  it("reuses the tab for the same params in any order and splits on other params", () => {
    const reordered = { ...target, params: { pr: "acme/shop#2", runId: "r1" } };
    expect(workspaceTabTargetsEqual(target, reordered)).toBe(true);
    expect(buildDeterministicWorkspaceTabId(reordered)).toBe(
      buildDeterministicWorkspaceTabId(target),
    );
    const others: WorkspaceTabTarget[] = [
      { ...target, params: { runId: "r2", pr: "acme/shop#2" } },
      { ...target, params: { runId: "r1" } },
      { ...target, screenId: "inbox" },
      { ...target, pluginId: "asks" },
      { ...target, serverId: "remote" },
    ];
    for (const other of others) {
      expect(workspaceTabTargetsEqual(target, other)).toBe(false);
      expect(buildDeterministicWorkspaceTabId(other)).not.toBe(
        buildDeterministicWorkspaceTabId(target),
      );
    }
  });
});
