import { describe, expect, it } from "vitest";
import type { DeliveryAgentCandidate } from "@/git/delivery-agent";
import type { WorkspaceSummaryItem } from "@/plugins/workspace-summary/store";
import type { PluginWorkspacePullRequest } from "@getpaseo/plugin/client";
import {
  archiveCloseBlockLine,
  archiveConfirmLabel,
  archivePullRequestRef,
  archivePullRequestsHint,
  buildCloseAndArchiveMessage,
  latestDoneCardAgentId,
  pickCloseAgentId,
  readArchiveOpenPullRequests,
  type ArchiveOpenPullRequest,
} from "./archive-open-pr";

const t = (key: string, options?: Record<string, unknown>) =>
  `${key.split(".").pop()}${options ? JSON.stringify(options) : ""}`;

const URL_318 = "https://github.com/acme/shop/pull/318";

const PR: ArchiveOpenPullRequest = {
  key: URL_318,
  number: 318,
  url: URL_318,
  forge: "github",
  ref: "#318",
  title: "feat(product): warranty badge",
  facts: "checksFailing",
  tone: "danger",
};

function status(overrides: Record<string, unknown> = {}) {
  return {
    url: URL_318,
    title: "feat(product): warranty badge",
    state: "open",
    baseRefName: "main",
    headRefName: "warranty-badge",
    isMerged: false,
    checksStatus: "failure" as const,
    ...overrides,
  };
}

function pluginPr(
  number: number,
  overrides: Partial<PluginWorkspacePullRequest> = {},
): PluginWorkspacePullRequest {
  const url = `https://github.com/acme/shop/pull/${number}`;
  return { id: url, number, title: `PR ${number}`, url, state: "open", ...overrides };
}

function read(input: {
  status?: ReturnType<typeof status> | null;
  forge?: string;
  plugin?: PluginWorkspacePullRequest[] | null;
}) {
  return readArchiveOpenPullRequests({
    status: input.status === undefined ? status() : input.status,
    forge: input.forge ?? "github",
    plugin: input.plugin ?? null,
    t,
  });
}

describe("readArchiveOpenPullRequests", () => {
  it("reads the open branch PR with Overview's facts and tone", () => {
    expect(read({})).toEqual([PR]);
    expect(read({ status: status({ isDraft: true, checksStatus: undefined }) })[0]).toMatchObject({
      facts: "draft",
      tone: "muted",
    });
    expect(
      read({ status: status({ checksStatus: "success", reviewDecision: "approved" }) })[0],
    ).toMatchObject({ facts: "checksPassed · approved", tone: "ok" });
  });

  it("lists nothing without PR state, or for a merged or closed PR (A4: no checklist)", () => {
    expect(read({ status: null })).toEqual([]);
    expect(read({ status: status({ isMerged: true }) })).toEqual([]);
    expect(read({ status: status({ state: "closed" }) })).toEqual([]);
  });

  it("reads the state in either case, as Overview's line does", () => {
    expect(read({ status: status({ state: "OPEN" }) })[0]?.number).toBe(318);
  });

  it("lists the plugin's stack in its order, the branch PR once (A4-s3)", () => {
    const rows = read({
      plugin: [
        pluginPr(317, { state: "merged" }),
        pluginPr(318, { facts: "2 failing", tone: "danger" }),
        pluginPr(319, { state: "draft" }),
        pluginPr(320, { facts: "checks running" }),
        pluginPr(321, { state: "closed" }),
      ],
    });
    expect(rows.map((row) => [row.ref, row.facts, row.tone])).toEqual([
      ["#318", "2 failing", "danger"],
      ["#319", "draft", "muted"],
      ["#320", "checks running", "muted"],
    ]);
  });

  it("names a linked PR in another repository by its repository", () => {
    const linked = pluginPr(58, {
      repo: "paseo-prs",
      url: "https://github.com/acme/paseo-prs/pull/58",
    });
    const rows = read({ plugin: [pluginPr(318), linked] });
    expect(rows.map((row) => [row.ref, row.url])).toEqual([
      ["#318", URL_318],
      ["paseo-prs#58", "https://github.com/acme/paseo-prs/pull/58"],
    ]);
  });

  it("lets the plugin's list win over the host's branch PR, as Overview does", () => {
    // The host's poll still says OPEN; paseo-prs already saw it merged.
    expect(read({ plugin: [pluginPr(318, { state: "merged" })] })).toEqual([]);
    // An empty list says there are none.
    expect(read({ plugin: [] })).toEqual([]);
    // No plugin list: the host's branch PR.
    expect(read({ plugin: null }).map((row) => row.ref)).toEqual(["#318"]);
  });

  it("lists the plugin's PRs when the host has no open PR", () => {
    expect(read({ status: null, plugin: [pluginPr(319)] }).map((row) => row.ref)).toEqual(["#319"]);
  });
});

describe("archivePullRequestRef", () => {
  it("uses the forge's number prefix", () => {
    expect(archivePullRequestRef(PR)).toBe("#318");
    expect(archivePullRequestRef({ number: 7, forge: "gitlab" })).toBe("!7");
  });
});

describe("archiveConfirmLabel", () => {
  it("archives with nothing ticked (A4-s1) and names the PRs to close when ticked (A4-s2)", () => {
    expect(archiveConfirmLabel(0, "github", t)).toBe("confirm");
    expect(archiveConfirmLabel(1, "github", t)).toBe('closeThenArchive{"count":1}');
    expect(archiveConfirmLabel(2, "github", t)).toBe('closeThenArchive{"count":2}');
  });

  it("says MR on GitLab", () => {
    expect(archiveConfirmLabel(1, "gitlab", t)).toBe('closeThenArchive{"count":1,"context":"mr"}');
  });
});

describe("archivePullRequestsHint", () => {
  it("says what ticking does, then what confirming does", () => {
    expect(archivePullRequestsHint({ tickedCount: 0, forge: "github" }, t)).toBe("tickToClose{}");
    expect(archivePullRequestsHint({ tickedCount: 0, forge: "gitlab" }, t)).toBe(
      'tickToClose{"context":"mr"}',
    );
    expect(archivePullRequestsHint({ tickedCount: 2, forge: "github" }, t)).toBe(
      'agentCloses{"count":2}',
    );
  });
});

describe("archiveCloseBlockLine", () => {
  it("sends the owner to the forge when no agent can close (A4-s5)", () => {
    expect(archiveCloseBlockLine({ block: "noAgent", prCount: 1, forge: "github" }, t)).toBe(
      'noAgentToClose{"count":1,"forge":"GitHub"}',
    );
  });
  it("asks to update a host that can't queue the message", () => {
    expect(archiveCloseBlockLine({ block: "updateHost", prCount: 1, forge: "gitlab" }, t)).toBe(
      'updateHostToClose{"context":"mr"}',
    );
  });
});

describe("buildCloseAndArchiveMessage", () => {
  it("closes by URL, keeps the branch, then archives with force after warnings", () => {
    expect(
      buildCloseAndArchiveMessage({ pullRequests: [PR], workspaceId: "ws-7", force: true }),
    ).toBe(
      "Close PR #318 (https://github.com/acme/shop/pull/318) with " +
        "`gh pr close https://github.com/acme/shop/pull/318`. " +
        "Keep the branches and add no comments. " +
        "A PR that is already merged or closed counts as closed. " +
        "Once all of them are closed, archive this workspace with the `archive_workspace` tool, " +
        "workspaceId `ws-7`, force: true — the owner confirmed the archive and its warnings. " +
        "If you can't close every one of them, say which in your status and don't archive.",
    );
  });

  it("closes every ticked PR by its own URL, another repository's too (A4-s3)", () => {
    const linked: ArchiveOpenPullRequest = {
      ...PR,
      key: "https://github.com/acme/paseo-prs/pull/58",
      number: 58,
      url: "https://github.com/acme/paseo-prs/pull/58",
      ref: "paseo-prs#58",
    };
    const message = buildCloseAndArchiveMessage({
      pullRequests: [PR, linked],
      workspaceId: "ws-7",
      force: false,
    });
    expect(message).toContain("with `gh pr close https://github.com/acme/shop/pull/318`.");
    expect(message).toContain(
      "Close PR paseo-prs#58 (https://github.com/acme/paseo-prs/pull/58) with " +
        "`gh pr close https://github.com/acme/paseo-prs/pull/58`.",
    );
  });

  it("archives without force when the owner saw no warnings", () => {
    const message = buildCloseAndArchiveMessage({
      pullRequests: [PR],
      workspaceId: "ws-7",
      force: false,
    });
    expect(message).not.toContain("force: true");
    expect(message).toContain(
      "Once all of them are closed, archive this workspace with the `archive_workspace` tool, " +
        "workspaceId `ws-7`, without force. If the archive is blocked, report its warnings in your status and " +
        "don't retry with force.",
    );
  });

  it("names no gh command for another forge", () => {
    const message = buildCloseAndArchiveMessage({
      pullRequests: [
        {
          ...PR,
          forge: "gitlab",
          ref: "!318",
          url: "https://gitlab.com/acme/shop/-/merge_requests/9",
        },
      ],
      workspaceId: "ws-7",
      force: false,
    });
    expect(message).toContain("Close MR !318 (https://gitlab.com/acme/shop/-/merge_requests/9).");
    expect(message).not.toContain("gh pr close");
  });
});

function card(agentId: string, state: "done" | "working", updatedAt: number) {
  return { agentId, state, updatedAt, summary: "" };
}

function item(
  cards: ReturnType<typeof card>[],
  overrides: Partial<WorkspaceSummaryItem> = {},
): WorkspaceSummaryItem {
  return {
    entryKey: 1,
    serverId: "srv-1",
    pluginId: "paseo-status",
    itemId: "status",
    workspaceId: "ws-1",
    title: "Status",
    cards,
    ...overrides,
  } as WorkspaceSummaryItem;
}

describe("latestDoneCardAgentId", () => {
  const target = { serverId: "srv-1", workspaceId: "ws-1" };

  it("picks the newest Done card of the workspace", () => {
    const items = [
      item([card("old", "done", 1), card("new", "done", 3), card("busy", "working", 5)]),
      item([card("elsewhere", "done", 9)], { workspaceId: "ws-2" }),
      item([card("other-host", "done", 9)], { serverId: "srv-2" }),
    ];
    expect(latestDoneCardAgentId(items, target)).toBe("new");
  });

  it("is null without a Done card", () => {
    expect(latestDoneCardAgentId([item([card("busy", "working", 5)])], target)).toBeNull();
  });
});

describe("pickCloseAgentId", () => {
  function agent(id: string, overrides: Partial<DeliveryAgentCandidate> = {}) {
    return {
      id,
      serverId: "srv-1",
      labels: {},
      workspaceId: "ws-1",
      archivedAt: null,
      parentAgentId: null,
      lastActivityAt: new Date("2026-12-21T09:00:00Z"),
      ...overrides,
    };
  }

  it("prefers the agent whose card said Done", () => {
    const agents = [
      agent("done"),
      agent("recent", { lastActivityAt: new Date("2026-12-21T10:00:00Z") }),
    ];
    expect(pickCloseAgentId({ agents, workspaceId: "ws-1", doneAgentId: "done" })).toBe("done");
  });

  it("falls back to the most recently active unarchived agent", () => {
    const agents = [
      agent("archived", {
        archivedAt: new Date(),
        lastActivityAt: new Date("2026-12-21T11:00:00Z"),
      }),
      agent("recent", { lastActivityAt: new Date("2026-12-21T10:00:00Z") }),
      agent("old"),
    ];
    expect(pickCloseAgentId({ agents, workspaceId: "ws-1", doneAgentId: "archived" })).toBe(
      "recent",
    );
    expect(pickCloseAgentId({ agents, workspaceId: "ws-1", doneAgentId: null })).toBe("recent");
  });

  it("is null when the workspace has no agent (A4-s5)", () => {
    expect(
      pickCloseAgentId({
        agents: [agent("a", { workspaceId: "ws-2" })],
        workspaceId: "ws-1",
        doneAgentId: null,
      }),
    ).toBeNull();
  });
});
