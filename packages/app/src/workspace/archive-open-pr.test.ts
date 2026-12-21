import { describe, expect, it } from "vitest";
import type { DeliveryAgentCandidate } from "@/git/delivery-agent";
import type { WorkspaceSummaryItem } from "@/plugins/workspace-summary/store";
import {
  archiveConfirmLabel,
  archivePullRequestFacts,
  archivePullRequestRef,
  archivePullRequestsHint,
  buildCloseAndArchiveMessage,
  latestDoneCardAgentId,
  pickCloseAgentId,
  readArchiveOpenPullRequest,
  type ArchiveOpenPullRequest,
} from "./archive-open-pr";

const t = (key: string, options?: Record<string, unknown>) =>
  `${key.split(".").pop()}${options ? JSON.stringify(options) : ""}`;

const PR: ArchiveOpenPullRequest = {
  number: 318,
  url: "https://github.com/acme/shop/pull/318",
  forge: "github",
  title: "feat(product): warranty badge",
  isDraft: false,
  checksStatus: "failure",
  reviewDecision: null,
};

function status(overrides: Record<string, unknown> = {}) {
  return {
    url: PR.url,
    title: PR.title ?? "",
    state: "open",
    baseRefName: "main",
    headRefName: "warranty-badge",
    isMerged: false,
    checksStatus: "failure" as const,
    ...overrides,
  };
}

describe("readArchiveOpenPullRequest", () => {
  it("reads the open branch PR", () => {
    expect(readArchiveOpenPullRequest(status(), "github")).toEqual({
      ...PR,
      checksStatus: "failure",
      reviewDecision: undefined,
    });
  });

  it("is null without PR state, or for a merged or closed PR (A4: no checklist)", () => {
    expect(readArchiveOpenPullRequest(null, "github")).toBeNull();
    expect(readArchiveOpenPullRequest(status({ isMerged: true }), "github")).toBeNull();
    expect(readArchiveOpenPullRequest(status({ state: "closed" }), "github")).toBeNull();
  });

  it("reads the state in either case, as Overview's line does", () => {
    expect(readArchiveOpenPullRequest(status({ state: "OPEN" }), "github")?.number).toBe(318);
  });
});

describe("archivePullRequestFacts", () => {
  it("uses Overview's words, a draft first", () => {
    expect(archivePullRequestFacts(PR, t)).toBe("checksFailing");
    expect(archivePullRequestFacts({ ...PR, isDraft: true, checksStatus: undefined }, t)).toBe(
      "draft",
    );
    expect(
      archivePullRequestFacts(
        { ...PR, checksStatus: "success", reviewDecision: "approved", isDraft: true },
        t,
      ),
    ).toBe("draft · checksPassed · approved");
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
  const base = { canClose: true, tickedCount: 0, prCount: 1, forge: "github" };

  it("says what ticking does, then what confirming does", () => {
    expect(archivePullRequestsHint(base, t)).toBe("tickToClose{}");
    expect(archivePullRequestsHint({ ...base, forge: "gitlab" }, t)).toBe(
      'tickToClose{"context":"mr"}',
    );
    expect(archivePullRequestsHint({ ...base, tickedCount: 1 }, t)).toBe('agentCloses{"count":1}');
  });

  it("sends the owner to the forge when no agent can close (A4-s5)", () => {
    expect(archivePullRequestsHint({ ...base, canClose: false, tickedCount: 1 }, t)).toBe(
      'noAgentToClose{"count":1,"forge":"GitHub"}',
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
        "Keep the branch and add no comment. " +
        "Then archive this workspace with the `archive_workspace` tool, workspaceId `ws-7`, " +
        "force: true — the owner confirmed the archive and its warnings. " +
        "If you can't close a PR, say so in your status and don't archive.",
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
      "Then archive this workspace with the `archive_workspace` tool, workspaceId `ws-7`, " +
        "without force. If the archive is blocked, report its warnings in your status and " +
        "don't retry with force.",
    );
  });

  it("names no gh command for another forge", () => {
    const message = buildCloseAndArchiveMessage({
      pullRequests: [
        { ...PR, forge: "gitlab", url: "https://gitlab.com/acme/shop/-/merge_requests/9" },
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
