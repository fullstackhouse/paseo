import { describe, expect, it, vi } from "vitest";
import type { WorkspaceArchiveWarning } from "@getpaseo/protocol/messages";
import { WorkspaceArchiveBlockedError } from "@/workspace/workspace-archive";
import { useSessionStore, type Agent, type WorkspaceDescriptor } from "@/stores/session-store";
import type { ToastApi } from "@/components/toast-host";
import type { SidebarWorkspaceEntry } from "@/hooks/use-sidebar-workspaces-list";
import {
  archiveSelectedWorkspaces,
  type BulkArchiveClient,
  type BulkArchivePullRequests,
  type BulkArchiveWorkspacesDeps,
} from "./archive-selected";
import type { ArchiveOpenPullRequest } from "@/workspace/archive-open-pr";
import type { ArchivePrDecision } from "@/workspace/archive-pr-confirmation";

function makeEntry(
  overrides: Partial<SidebarWorkspaceEntry> & { workspaceId: string },
): SidebarWorkspaceEntry {
  return {
    workspaceKey: `srv:${overrides.workspaceId}`,
    serverId: "srv",
    projectViewKey: "prj-view",
    projectName: "Repo",
    projectRootPath: "/repo",
    workspaceDirectory: `/repo/${overrides.workspaceId}`,
    workspaceDirectoryLabel: overrides.workspaceId,
    projectKind: "git",
    workspaceKind: "local_checkout",
    name: overrides.workspaceId,
    title: null,
    currentBranch: overrides.workspaceId,
    statusBucket: "done",
    statusEnteredAt: null,
    waitingOn: 0,
    heartbeatCount: 0,
    createdAt: null,
    lastUserMessageAt: null,
    archivingAt: null,
    diffStat: null,
    prHint: null,
    pinnedAt: null,
    background: false,
    labels: [],
    scripts: [],
    hasRunningScripts: false,
    archiveHasUncommittedChanges: null,
    archiveUnpushedCommitCount: null,
    ...overrides,
  };
}

function createFakeToast(): { toast: ToastApi; errors: string[] } {
  const errors: string[] = [];
  return {
    errors,
    toast: {
      show: () => () => {},
      copied: () => {},
      error: (message) => errors.push(message),
    },
  };
}

/** An Undo batch result whose batch never gets more archives. */
function undoBatchResult(
  result: Partial<Awaited<ReturnType<BulkArchiveWorkspacesDeps["archiveWithUndo"]>>> = {},
): Awaited<ReturnType<BulkArchiveWorkspacesDeps["archiveWithUndo"]>> {
  return {
    failures: [],
    showPartialFailure: () => false,
    archiveMore: async () => {
      throw new Error("This batch is never asked to archive more");
    },
    ...result,
  };
}

function createFakeClient(): BulkArchiveClient {
  return {
    archiveWorkspace: async () => ({ error: null }),
    undoWorkspaceArchive: async () => {},
    inspectWorkspaceArchive: async () => {
      throw new Error("This host does not inspect archives");
    },
    getCheckoutStatus: async () =>
      ({
        isGit: true,
        isDirty: false,
        aheadOfOrigin: 0,
      }) as Awaited<ReturnType<BulkArchiveClient["getCheckoutStatus"]>>,
  };
}

/** A selection whose workspaces have no open PR: bulk archive as before SPEC-015. */
const NO_OPEN_PULL_REQUESTS: BulkArchiveWorkspacesDeps["pullRequests"] = {
  read: () => [],
  closeBlock: () => null,
  confirm: async () => {
    throw new Error("No open PR: the PR sheet never opens");
  },
  sendClose: async () => {
    throw new Error("No open PR: no agent is asked to close one");
  },
};

describe("archiveSelectedWorkspaces", () => {
  it("archives multiple workspaces with one undo batch and redirects active workspace first", async () => {
    const order: string[] = [];
    const client = createFakeClient();
    const { toast, errors } = createFakeToast();
    const confirmArchiveWarnings = vi.fn(async () => true);
    const deps: BulkArchiveWorkspacesDeps = {
      pullRequests: NO_OPEN_PULL_REQUESTS,
      getClient: () => client,
      supportsUndo: () => true,
      supportsArchiveWarnings: () => false,
      readWorktreeRisk: async () => ({ isDirty: false, aheadOfOrigin: 0 }),
      confirmArchiveWarnings,
      archiveWithUndo: async (input) => {
        order.push(
          `archive:${input.entries.map((entry) => entry.workspace.workspaceId).join(",")}`,
        );
        return undoBatchResult();
      },
      archiveWithoutUndo: async () => ({ status: "archived", directoryLeftBehind: null }),
      hasActiveUndo: () => false,
      purgeWorkspaceState: vi.fn(),
      redirectActiveWorkspace: (workspace) => {
        order.push(`redirect:${workspace.workspaceId}`);
      },
    };

    const ok = await archiveSelectedWorkspaces({
      workspaces: [makeEntry({ workspaceId: "w1" }), makeEntry({ workspaceId: "w2" })],
      toast,
      onArchiveStarted: () => order.push("exit-selection"),
      deps,
    });

    expect(ok).toBe(true);
    expect(errors).toEqual([]);
    expect(order).toEqual(["redirect:w1", "redirect:w2", "exit-selection", "archive:w1,w2"]);
    expect(confirmArchiveWarnings).not.toHaveBeenCalled();
  });

  it("keeps select mode open when the user cancels a risky worktree confirmation", async () => {
    const client = createFakeClient();
    const { toast, errors } = createFakeToast();
    const onArchiveStarted = vi.fn();
    const archiveWithUndo = vi.fn(async () => undoBatchResult());
    const confirmArchiveWarnings = vi.fn(async () => false);

    const ok = await archiveSelectedWorkspaces({
      workspaces: [
        makeEntry({ workspaceId: "w1", workspaceKind: "worktree", name: "feat-wip" }),
        makeEntry({ workspaceId: "w2", workspaceKind: "local_checkout", name: "main" }),
      ],
      toast,
      onArchiveStarted,
      deps: {
        pullRequests: NO_OPEN_PULL_REQUESTS,
        getClient: () => client,
        supportsUndo: () => true,
        supportsArchiveWarnings: () => false,
        readWorktreeRisk: async () => ({ isDirty: true, aheadOfOrigin: 1 }),
        confirmArchiveWarnings,
        archiveWithUndo,
        archiveWithoutUndo: async () => ({ status: "archived", directoryLeftBehind: null }),
        hasActiveUndo: () => false,
        purgeWorkspaceState: vi.fn(),
        redirectActiveWorkspace: vi.fn(),
      },
    });

    expect(ok).toBe(false);
    expect(errors).toEqual([]);
    expect(confirmArchiveWarnings).toHaveBeenCalledWith({
      totalCount: 2,
      workspaces: [
        { workspaceName: "feat-wip", reasons: ["Uncommitted changes", "1 unpushed commit"] },
      ],
    });
    expect(onArchiveStarted).not.toHaveBeenCalled();
    expect(archiveWithUndo).not.toHaveBeenCalled();
  });

  it("shows a disconnect error and aborts before archiving when any host is offline", async () => {
    const { toast, errors } = createFakeToast();
    const onArchiveStarted = vi.fn();

    const ok = await archiveSelectedWorkspaces({
      workspaces: [makeEntry({ workspaceId: "w1" })],
      toast,
      onArchiveStarted,
      deps: {
        pullRequests: NO_OPEN_PULL_REQUESTS,
        getClient: () => null,
        supportsUndo: () => true,
        supportsArchiveWarnings: () => false,
        readWorktreeRisk: vi.fn(),
        confirmArchiveWarnings: vi.fn(),
        archiveWithUndo: vi.fn(),
        archiveWithoutUndo: vi.fn(),
        hasActiveUndo: () => false,
        purgeWorkspaceState: vi.fn(),
        redirectActiveWorkspace: vi.fn(),
      },
    });

    expect(ok).toBe(false);
    expect(errors).toEqual(["Host is not connected"]);
    expect(onArchiveStarted).not.toHaveBeenCalled();
  });

  it("reports multi-workspace failures when more than one archive fails", async () => {
    const client = createFakeClient();
    const { toast, errors } = createFakeToast();

    const ok = await archiveSelectedWorkspaces({
      workspaces: [makeEntry({ workspaceId: "w1" }), makeEntry({ workspaceId: "w2" })],
      toast,
      onArchiveStarted: vi.fn(),
      deps: {
        pullRequests: NO_OPEN_PULL_REQUESTS,
        getClient: () => client,
        supportsUndo: () => true,
        supportsArchiveWarnings: () => false,
        readWorktreeRisk: vi.fn(),
        confirmArchiveWarnings: vi.fn(),
        archiveWithUndo: async () =>
          undoBatchResult({
            failures: [
              { workspace: { serverId: "srv", workspaceId: "w1" }, error: new Error("boom 1") },
              { workspace: { serverId: "srv", workspaceId: "w2" }, error: new Error("boom 2") },
            ],
          }),
        archiveWithoutUndo: vi.fn(),
        hasActiveUndo: () => false,
        purgeWorkspaceState: vi.fn(),
        redirectActiveWorkspace: vi.fn(),
      },
    });

    expect(ok).toBe(false);
    expect(errors).toEqual(["Failed to archive 2 workspaces"]);
  });

  it("keeps Undo open via showPartialFailure instead of replacing it with toast.error on partial failure", async () => {
    const client = createFakeClient();
    const { toast, errors } = createFakeToast();
    const partialErrors: string[] = [];

    const ok = await archiveSelectedWorkspaces({
      workspaces: [makeEntry({ workspaceId: "w1" }), makeEntry({ workspaceId: "w2" })],
      toast,
      onArchiveStarted: vi.fn(),
      deps: {
        pullRequests: NO_OPEN_PULL_REQUESTS,
        getClient: () => client,
        supportsUndo: () => true,
        supportsArchiveWarnings: () => false,
        readWorktreeRisk: vi.fn(),
        confirmArchiveWarnings: vi.fn(),
        archiveWithUndo: async () =>
          undoBatchResult({
            failures: [
              {
                workspace: { serverId: "srv", workspaceId: "w2" },
                error: new Error("Host offline"),
              },
            ],
            showPartialFailure: (message) => {
              partialErrors.push(message);
              return true;
            },
          }),
        archiveWithoutUndo: vi.fn(),
        hasActiveUndo: () => false,
        purgeWorkspaceState: vi.fn(),
        redirectActiveWorkspace: vi.fn(),
      },
    });

    expect(ok).toBe(false);
    expect(partialErrors).toEqual(["Host offline"]);
    expect(errors).toEqual([]);
  });

  it("warns before bulk archiving a local workspace that has a running agent", async () => {
    const client = createFakeClient();
    const { toast } = createFakeToast();
    const confirmArchiveWarnings = vi.fn(async () => false);
    const archiveWithUndo = vi.fn();
    const now = new Date("2026-12-10T00:00:00.000Z");

    useSessionStore.getState().initializeSession("srv", null as never, 1);
    useSessionStore.getState().setWorkspaces(
      "srv",
      new Map<string, WorkspaceDescriptor>([
        [
          "w1",
          {
            createdAt: null,
            lastUserMessageAt: null,
            id: "w1",
            projectId: "prj",
            projectDisplayName: "Repo",
            projectRootPath: "/repo",
            workspaceDirectory: "/repo/w1",
            projectKind: "git",
            workspaceKind: "local_checkout",
            name: "w1",
            status: "running",
            statusEnteredAt: null,
            archivingAt: null,
            diffStat: null,
            scripts: [],
          },
        ],
      ]),
    );
    useSessionStore.getState().setAgents(
      "srv",
      new Map<string, Agent>([
        [
          "a1",
          {
            serverId: "srv",
            id: "a1",
            provider: "codex",
            status: "running",
            turn: { phase: "open", turnId: "t1", startedAt: now, cancellationRequestId: null },
            createdAt: now,
            updatedAt: now,
            lastUserMessageAt: null,
            lastActivityAt: now,
            capabilities: {
              supportsStreaming: true,
              supportsSessionPersistence: true,
              supportsDynamicModes: false,
              supportsMcpServers: false,
              supportsReasoningStream: false,
              supportsToolInvocations: true,
            },
            currentModeId: null,
            availableModes: [],
            pendingPermissions: [],
            persistence: null,
            title: null,
            cwd: "/repo/w1",
            workspaceId: "w1",
            model: null,
            parentAgentId: null,
            labels: {},
          },
        ],
      ]),
    );

    try {
      const ok = await archiveSelectedWorkspaces({
        workspaces: [makeEntry({ workspaceId: "w1", workspaceKind: "local_checkout", name: "w1" })],
        toast,
        onArchiveStarted: vi.fn(),
        deps: {
          pullRequests: NO_OPEN_PULL_REQUESTS,
          getClient: () => client,
          supportsUndo: () => true,
          supportsArchiveWarnings: () => false,
          readWorktreeRisk: vi.fn(),
          confirmArchiveWarnings,
          archiveWithUndo,
          archiveWithoutUndo: vi.fn(),
          hasActiveUndo: () => false,
          purgeWorkspaceState: vi.fn(),
          redirectActiveWorkspace: vi.fn(),
        },
      });

      expect(ok).toBe(false);
      expect(confirmArchiveWarnings).toHaveBeenCalledWith({
        totalCount: 1,
        workspaces: [
          {
            workspaceName: "w1",
            reasons: ["1 running agent will be stopped (Undo cannot resume a stopped turn)"],
          },
        ],
      });
      expect(archiveWithUndo).not.toHaveBeenCalled();
    } finally {
      useSessionStore.getState().clearSession("srv");
    }
  });

  it("routes a late failure from a superseded batch to fallbackErrorToast so a newer batch keeps its Undo", async () => {
    const client = createFakeClient();
    const sidebar = createFakeToast();
    const app = createFakeToast();

    const ok = await archiveSelectedWorkspaces({
      workspaces: [makeEntry({ workspaceId: "w1" })],
      toast: sidebar.toast,
      fallbackErrorToast: app.toast,
      onArchiveStarted: vi.fn(),
      deps: {
        pullRequests: NO_OPEN_PULL_REQUESTS,
        getClient: () => client,
        supportsUndo: () => true,
        supportsArchiveWarnings: () => false,
        readWorktreeRisk: vi.fn(),
        confirmArchiveWarnings: vi.fn(),
        archiveWithUndo: async () =>
          undoBatchResult({
            failures: [
              {
                workspace: { serverId: "srv", workspaceId: "w1" },
                error: new Error("Host timed out"),
              },
            ],
            // This batch's own undo window was closed when a newer batch superseded it.
            showPartialFailure: () => false,
          }),
        archiveWithoutUndo: vi.fn(),
        hasActiveUndo: () => true,
        purgeWorkspaceState: vi.fn(),
        redirectActiveWorkspace: vi.fn(),
      },
    });

    expect(ok).toBe(false);
    expect(sidebar.errors).toEqual([]);
    expect(app.errors).toEqual(["Host timed out"]);
  });
});

const DIRTY_WORKTREE: WorkspaceArchiveWarning = {
  code: "worktree.uncommitted_changes",
  params: { files: 2, additions: 4, deletions: 1 },
  message: "2 files have uncommitted changes that will be deleted.",
};
const RUNNING_AGENT: WorkspaceArchiveWarning = {
  code: "agents.running",
  params: { count: 1 },
  message: "1 agent is still running and will be stopped.",
};

/** A host that checks archives: it answers inspect with `warnings` and records what it was asked. */
function createInspectingHost(warnings: Record<string, WorkspaceArchiveWarning[]>) {
  const inspected: string[][] = [];
  const checkoutStatusReads: string[] = [];
  const client: BulkArchiveClient = {
    ...createFakeClient(),
    getCheckoutStatus: async (cwd) => {
      checkoutStatusReads.push(cwd);
      throw new Error("A host that inspects archives is never asked for git status");
    },
    inspectWorkspaceArchive: async (workspaceIds) => {
      inspected.push([...workspaceIds]);
      return {
        requestId: "inspect",
        error: null,
        results: workspaceIds.map((workspaceId) => ({
          workspaceId,
          warnings: warnings[workspaceId] ?? [],
          error: null,
        })),
      };
    },
  };
  return { client, inspected, checkoutStatusReads };
}

type ArchiveWithUndoInput = Parameters<BulkArchiveWorkspacesDeps["archiveWithUndo"]>[0];

type ArchiveBatchFailures = Awaited<
  ReturnType<BulkArchiveWorkspacesDeps["archiveWithUndo"]>
>["failures"];

/**
 * Records each archive batch as `[workspaceId, force]` pairs, and in `joinedBatches` the batch each
 * `archiveMore` added to.
 */
function recordArchiveBatches(respond: (batch: number) => ArchiveBatchFailures = () => []) {
  const batches: Array<Array<[string, boolean]>> = [];
  const joinedBatches: number[] = [];
  const archive = async (
    entries: ArchiveWithUndoInput["entries"],
  ): Promise<Awaited<ReturnType<BulkArchiveWorkspacesDeps["archiveWithUndo"]>>> => {
    batches.push(entries.map((entry) => [entry.workspace.workspaceId, entry.force === true]));
    const batch = batches.length;
    return {
      failures: respond(batch),
      showPartialFailure: () => false,
      archiveMore: (more) => {
        joinedBatches.push(batch);
        return archive(more);
      },
    };
  };
  const archiveWithUndo = (input: ArchiveWithUndoInput) => archive(input.entries);
  return { batches, joinedBatches, archiveWithUndo };
}

function inspectingDeps(input: {
  client: BulkArchiveClient;
  confirmArchiveWarnings: BulkArchiveWorkspacesDeps["confirmArchiveWarnings"];
  archiveWithUndo: BulkArchiveWorkspacesDeps["archiveWithUndo"];
}): BulkArchiveWorkspacesDeps {
  return {
    pullRequests: NO_OPEN_PULL_REQUESTS,
    getClient: () => input.client,
    supportsUndo: () => true,
    supportsArchiveWarnings: () => true,
    readWorktreeRisk: async () => {
      throw new Error("A host that inspects archives is never asked for worktree risk");
    },
    confirmArchiveWarnings: input.confirmArchiveWarnings,
    archiveWithUndo: input.archiveWithUndo,
    archiveWithoutUndo: vi.fn(),
    hasActiveUndo: () => false,
    purgeWorkspaceState: vi.fn(),
    redirectActiveWorkspace: vi.fn(),
  };
}

const FIVE_SELECTED = [
  makeEntry({ workspaceId: "w1", workspaceKind: "worktree" }),
  makeEntry({ workspaceId: "w2", workspaceKind: "worktree" }),
  makeEntry({ workspaceId: "w3", workspaceKind: "local_checkout" }),
  makeEntry({ workspaceId: "w4", workspaceKind: "local_checkout" }),
  makeEntry({ workspaceId: "w5", workspaceKind: "directory" }),
];

describe("archiveSelectedWorkspaces on a host that checks archives", () => {
  it("asks once about the whole selection and lists every warning in one dialog", async () => {
    const host = createInspectingHost({ w2: [DIRTY_WORKTREE], w4: [RUNNING_AGENT] });
    const confirmArchiveWarnings = vi.fn(async () => false);
    const { batches, archiveWithUndo } = recordArchiveBatches();
    const onArchiveStarted = vi.fn();

    const ok = await archiveSelectedWorkspaces({
      workspaces: FIVE_SELECTED,
      toast: createFakeToast().toast,
      onArchiveStarted,
      deps: inspectingDeps({ client: host.client, confirmArchiveWarnings, archiveWithUndo }),
    });

    expect({
      ok,
      inspected: host.inspected,
      checkoutStatusReads: host.checkoutStatusReads,
      confirm: confirmArchiveWarnings.mock.calls,
      batches,
      archiveStarted: onArchiveStarted.mock.calls.length,
    }).toEqual({
      ok: false,
      inspected: [["w1", "w2", "w3", "w4", "w5"]],
      checkoutStatusReads: [],
      confirm: [
        [
          {
            totalCount: 5,
            workspaces: [
              {
                workspaceName: "w2",
                reasons: [
                  "2 uncommitted files will be permanently deleted (4 added lines, 1 deleted line)",
                ],
              },
              {
                workspaceName: "w4",
                reasons: ["1 running agent will be stopped (Undo cannot resume a stopped turn)"],
              },
            ],
          },
        ],
      ],
      batches: [],
      archiveStarted: 0,
    });
  });

  it("forces only the warned workspaces once the user confirms", async () => {
    const host = createInspectingHost({ w2: [DIRTY_WORKTREE], w4: [RUNNING_AGENT] });
    const { batches, archiveWithUndo } = recordArchiveBatches();

    const ok = await archiveSelectedWorkspaces({
      workspaces: FIVE_SELECTED,
      toast: createFakeToast().toast,
      onArchiveStarted: vi.fn(),
      deps: inspectingDeps({
        client: host.client,
        confirmArchiveWarnings: async () => true,
        archiveWithUndo,
      }),
    });

    expect({ ok, batches }).toEqual({
      ok: true,
      batches: [
        [
          ["w1", false],
          ["w2", true],
          ["w3", false],
          ["w4", true],
          ["w5", false],
        ],
      ],
    });
  });

  it("archives without a dialog when nothing warns", async () => {
    const host = createInspectingHost({});
    const confirmArchiveWarnings = vi.fn(async () => true);
    const { batches, archiveWithUndo } = recordArchiveBatches();

    const ok = await archiveSelectedWorkspaces({
      workspaces: FIVE_SELECTED.slice(0, 2),
      toast: createFakeToast().toast,
      onArchiveStarted: vi.fn(),
      deps: inspectingDeps({ client: host.client, confirmArchiveWarnings, archiveWithUndo }),
    });

    expect({ ok, confirms: confirmArchiveWarnings.mock.calls.length, batches }).toEqual({
      ok: true,
      confirms: 0,
      batches: [
        [
          ["w1", false],
          ["w2", false],
        ],
      ],
    });
  });

  it("asks each host about its own part of the selection", async () => {
    const first = createInspectingHost({});
    const second = createInspectingHost({});
    const { archiveWithUndo } = recordArchiveBatches();

    await archiveSelectedWorkspaces({
      workspaces: [
        makeEntry({ workspaceId: "a1", serverId: "srv-a" }),
        makeEntry({ workspaceId: "b1", serverId: "srv-b" }),
        makeEntry({ workspaceId: "a2", serverId: "srv-a" }),
      ],
      toast: createFakeToast().toast,
      onArchiveStarted: vi.fn(),
      deps: {
        ...inspectingDeps({
          client: first.client,
          confirmArchiveWarnings: async () => true,
          archiveWithUndo,
        }),
        pullRequests: NO_OPEN_PULL_REQUESTS,
        getClient: (serverId) => (serverId === "srv-a" ? first.client : second.client),
      },
    });

    expect({ first: first.inspected, second: second.inspected }).toEqual({
      first: [["a1", "a2"]],
      second: [["b1"]],
    });
  });

  it("changes nothing and reports the host's error when the inspect fails", async () => {
    const { toast, errors } = createFakeToast();
    const { batches, archiveWithUndo } = recordArchiveBatches();
    const client: BulkArchiveClient = {
      ...createFakeClient(),
      inspectWorkspaceArchive: async () => ({
        requestId: "inspect",
        error: null,
        results: [{ workspaceId: "w1", warnings: [], error: "Workspace is already archived" }],
      }),
    };

    const ok = await archiveSelectedWorkspaces({
      workspaces: [makeEntry({ workspaceId: "w1" })],
      toast,
      onArchiveStarted: vi.fn(),
      deps: inspectingDeps({ client, confirmArchiveWarnings: vi.fn(), archiveWithUndo }),
    });

    expect({ ok, errors, batches }).toEqual({
      ok: false,
      errors: ["Workspace is already archived"],
      batches: [],
    });
  });

  it("asks again with the new warnings when the host blocks an archive that inspected clean, and keeps one Undo", async () => {
    const host = createInspectingHost({});
    const confirmArchiveWarnings = vi.fn(async () => true);
    const { batches, joinedBatches, archiveWithUndo } = recordArchiveBatches((batch) =>
      batch === 1
        ? [
            {
              workspace: { serverId: "srv", workspaceId: "w2" },
              error: new WorkspaceArchiveBlockedError([DIRTY_WORKTREE], DIRTY_WORKTREE.message),
            },
          ]
        : [],
    );
    const { toast, errors } = createFakeToast();

    const ok = await archiveSelectedWorkspaces({
      workspaces: FIVE_SELECTED.slice(0, 2),
      toast,
      onArchiveStarted: vi.fn(),
      deps: inspectingDeps({ client: host.client, confirmArchiveWarnings, archiveWithUndo }),
    });

    expect({
      ok,
      errors,
      confirm: confirmArchiveWarnings.mock.calls,
      batches,
      joinedBatches,
    }).toEqual({
      ok: true,
      errors: [],
      confirm: [
        [
          {
            totalCount: 1,
            workspaces: [
              {
                workspaceName: "w2",
                reasons: [
                  "2 uncommitted files will be permanently deleted (4 added lines, 1 deleted line)",
                ],
              },
            ],
          },
        ],
      ],
      batches: [
        [
          ["w1", false],
          ["w2", false],
        ],
        [["w2", true]],
      ],
      joinedBatches: [1],
    });
  });

  it("leaves a blocked workspace in place when the user cancels the new warnings", async () => {
    const host = createInspectingHost({});
    const { batches, archiveWithUndo } = recordArchiveBatches((batch) =>
      batch === 1
        ? [
            {
              workspace: { serverId: "srv", workspaceId: "w1" },
              error: new WorkspaceArchiveBlockedError([RUNNING_AGENT], RUNNING_AGENT.message),
            },
          ]
        : [],
    );
    const { toast, errors } = createFakeToast();

    const ok = await archiveSelectedWorkspaces({
      workspaces: [makeEntry({ workspaceId: "w1" })],
      toast,
      onArchiveStarted: vi.fn(),
      deps: inspectingDeps({
        client: host.client,
        confirmArchiveWarnings: async () => false,
        archiveWithUndo,
      }),
    });

    expect({ ok, errors, batches }).toEqual({
      ok: false,
      errors: [],
      batches: [[["w1", false]]],
    });
  });

  it("dispatches nested child workspaces before their enclosing ancestor in bulk archive", async () => {
    const parent = makeEntry({
      workspaceId: "wks_parent",
      workspaceDirectory: "/home/.paseo/workspaces/wks_parent",
    });
    const child = makeEntry({
      workspaceId: "wks_child",
      workspaceDirectory: "/home/.paseo/workspaces/wks_parent/app",
    });
    const host = createInspectingHost({
      wks_parent: [
        {
          code: "directory.not_empty",
          params: { entries: 1 },
          message: "This workspace's folder contains 1 item that will be permanently deleted.",
        },
      ],
    });
    const { batches, archiveWithUndo } = recordArchiveBatches();

    const ok = await archiveSelectedWorkspaces({
      workspaces: [parent, child],
      toast: createFakeToast().toast,
      onArchiveStarted: vi.fn(),
      deps: inspectingDeps({
        client: host.client,
        confirmArchiveWarnings: async () => true,
        archiveWithUndo,
      }),
    });

    expect({ ok, batches }).toEqual({
      ok: true,
      batches: [
        [
          ["wks_child", false],
          ["wks_parent", true],
        ],
      ],
    });
  });
});

describe("archiveSelectedWorkspaces on a host that does not check archives", () => {
  it("keeps the app's own git check and never asks the host to inspect", async () => {
    const inspected: string[][] = [];
    const client: BulkArchiveClient = {
      ...createFakeClient(),
      inspectWorkspaceArchive: async (workspaceIds) => {
        inspected.push([...workspaceIds]);
        throw new Error("Update the host to inspect workspace archive warnings");
      },
    };
    const { batches, archiveWithUndo } = recordArchiveBatches();

    const ok = await archiveSelectedWorkspaces({
      workspaces: [
        makeEntry({ workspaceId: "w1", workspaceKind: "worktree" }),
        makeEntry({ workspaceId: "w2", workspaceKind: "worktree" }),
      ],
      toast: createFakeToast().toast,
      onArchiveStarted: vi.fn(),
      deps: {
        ...inspectingDeps({ client, confirmArchiveWarnings: async () => true, archiveWithUndo }),
        supportsArchiveWarnings: () => false,
        readWorktreeRisk: async (_client, directory) => ({
          isDirty: directory === "/repo/w1",
          aheadOfOrigin: 0,
        }),
      },
    });

    expect({ ok, inspected, batches }).toEqual({
      ok: true,
      inspected: [],
      batches: [
        [
          ["w1", true],
          ["w2", false],
        ],
      ],
    });
  });
});

function openPr(number: number): ArchiveOpenPullRequest {
  const url = `https://github.com/acme/shop/pull/${number}`;
  return {
    key: url,
    number,
    url,
    forge: "github",
    ref: `#${number}`,
    title: null,
    facts: "",
    tone: "muted",
  };
}

/** Open PRs per workspace id; `w-no-agent` has no agent to close them. */
function pullRequestDeps(input: {
  open: Record<string, ArchiveOpenPullRequest[]>;
  answer: (request: Parameters<BulkArchivePullRequests["confirm"]>[0]) => ArchivePrDecision;
  /** Workspaces whose close request fails. */
  failFor?: string[];
}) {
  const requests: Parameters<BulkArchivePullRequests["confirm"]>[0][] = [];
  const askAgentToClose = vi.fn<BulkArchivePullRequests["sendClose"]>(async ({ workspace }) =>
    input.failFor?.includes(workspace.workspaceId)
      ? { kind: "failed", message: `No agent can close ${workspace.workspaceId}'s PRs` }
      : { kind: "sent", agentId: `agent-${workspace.workspaceId}` },
  );
  const pullRequests: BulkArchivePullRequests = {
    read: (workspace) => input.open[workspace.workspaceId] ?? [],
    closeBlock: (workspace) => (workspace.workspaceId === "w-no-agent" ? "noAgent" : null),
    confirm: async (request) => {
      requests.push(request);
      return input.answer(request);
    },
    sendClose: askAgentToClose,
  };
  return { pullRequests, requests, askAgentToClose };
}

// SPEC-015 A4-s6.
describe("archiveSelectedWorkspaces with open PRs in the selection", () => {
  it("lists each workspace's PRs under its name, in selection order, with the warnings", async () => {
    const host = createInspectingHost({ w2: [DIRTY_WORKTREE] });
    const { batches, archiveWithUndo } = recordArchiveBatches();
    const confirmArchiveWarnings = vi.fn(async () => true);
    const prs = pullRequestDeps({
      open: { w3: [openPr(402)], w1: [openPr(318), openPr(319)] },
      answer: () => ({ kind: "confirm", ticked: new Map() }),
    });

    const ok = await archiveSelectedWorkspaces({
      workspaces: FIVE_SELECTED,
      toast: createFakeToast().toast,
      onArchiveStarted: vi.fn(),
      deps: {
        ...inspectingDeps({ client: host.client, confirmArchiveWarnings, archiveWithUndo }),
        pullRequests: prs.pullRequests,
      },
    });

    const [request] = prs.requests;
    expect({
      title: request?.title,
      reasons: request?.reasons,
      groups: request?.groups.map((group) => [group.heading, group.pullRequests.length]),
      plainDialogs: confirmArchiveWarnings.mock.calls.length,
    }).toEqual({
      title: "Archive 5 workspaces?",
      reasons: [
        "w2: 2 uncommitted files will be permanently deleted (4 added lines, 1 deleted line)",
      ],
      groups: [
        ["w1", 2],
        ["w3", 1],
      ],
      // The sheet holds the warnings, so the plain dialog doesn't ask again.
      plainDialogs: 0,
    });
    // Nothing ticked: every workspace archives as bulk does, the warned one forced.
    expect({ ok, batches }).toEqual({
      ok: true,
      batches: [
        [
          ["w1", false],
          ["w2", true],
          ["w3", false],
          ["w4", false],
          ["w5", false],
        ],
      ],
    });
  });

  it("sends a workspace with ticked PRs to its agent and archives the rest", async () => {
    const host = createInspectingHost({ w1: [DIRTY_WORKTREE] });
    const { batches, archiveWithUndo } = recordArchiveBatches();
    const prs = pullRequestDeps({
      open: { w1: [openPr(318), openPr(319)], w2: [openPr(320)] },
      answer: () => ({ kind: "confirm", ticked: new Map([["srv:w1", [openPr(319)]]]) }),
    });

    const ok = await archiveSelectedWorkspaces({
      workspaces: FIVE_SELECTED.slice(0, 3),
      toast: createFakeToast().toast,
      onArchiveStarted: vi.fn(),
      deps: {
        ...inspectingDeps({
          client: host.client,
          confirmArchiveWarnings: vi.fn(),
          archiveWithUndo,
        }),
        pullRequests: prs.pullRequests,
      },
    });

    expect(prs.askAgentToClose).toHaveBeenCalledTimes(1);
    expect(prs.askAgentToClose.mock.calls[0]?.[0]).toMatchObject({
      workspace: { serverId: "srv", workspaceId: "w1" },
      pullRequests: [openPr(319)],
      // Its warnings were shown, so its agent archives with force.
      force: true,
    });
    expect({ ok, batches }).toEqual({
      ok: true,
      batches: [
        [
          ["w2", false],
          ["w3", false],
        ],
      ],
    });
  });

  it("archives nothing itself when every workspace goes to its agent", async () => {
    const host = createInspectingHost({});
    const { batches, archiveWithUndo } = recordArchiveBatches();
    const onArchiveStarted = vi.fn();
    const prs = pullRequestDeps({
      open: { w1: [openPr(318)] },
      answer: () => ({ kind: "confirm", ticked: new Map([["srv:w1", [openPr(318)]]]) }),
    });

    const ok = await archiveSelectedWorkspaces({
      workspaces: FIVE_SELECTED.slice(0, 1),
      toast: createFakeToast().toast,
      onArchiveStarted,
      deps: {
        ...inspectingDeps({
          client: host.client,
          confirmArchiveWarnings: vi.fn(),
          archiveWithUndo,
        }),
        pullRequests: prs.pullRequests,
      },
    });

    expect({ ok, batches, started: onArchiveStarted.mock.calls.length }).toEqual({
      ok: true,
      batches: [],
      started: 0,
    });
  });

  it("marks a workspace without an agent so its PRs can't be ticked", async () => {
    const host = createInspectingHost({});
    const prs = pullRequestDeps({
      open: { "w-no-agent": [openPr(402)] },
      answer: () => ({ kind: "cancel" }),
    });
    const { batches, archiveWithUndo } = recordArchiveBatches();

    const ok = await archiveSelectedWorkspaces({
      workspaces: [makeEntry({ workspaceId: "w-no-agent" }), FIVE_SELECTED[0]!],
      toast: createFakeToast().toast,
      onArchiveStarted: vi.fn(),
      deps: {
        ...inspectingDeps({
          client: host.client,
          confirmArchiveWarnings: vi.fn(),
          archiveWithUndo,
        }),
        pullRequests: prs.pullRequests,
      },
    });

    expect(prs.requests[0]?.groups.map((group) => group.closeBlock)).toEqual(["noAgent"]);
    // Cancel leaves everything as it was.
    expect({ ok, batches, asked: prs.askAgentToClose.mock.calls.length }).toEqual({
      ok: false,
      batches: [],
      asked: 0,
    });
  });

  it("keeps the plain warnings dialog when nothing in the selection has an open PR", async () => {
    const host = createInspectingHost({ w2: [DIRTY_WORKTREE] });
    const confirmArchiveWarnings = vi.fn(async () => true);
    const { archiveWithUndo } = recordArchiveBatches();
    const prs = pullRequestDeps({
      open: {},
      answer: () => {
        throw new Error("No open PR: the sheet never opens");
      },
    });

    const ok = await archiveSelectedWorkspaces({
      workspaces: FIVE_SELECTED.slice(0, 2),
      toast: createFakeToast().toast,
      onArchiveStarted: vi.fn(),
      deps: {
        ...inspectingDeps({ client: host.client, confirmArchiveWarnings, archiveWithUndo }),
        pullRequests: prs.pullRequests,
      },
    });

    expect({ ok, plainDialogs: confirmArchiveWarnings.mock.calls.length }).toEqual({
      ok: true,
      plainDialogs: 1,
    });
  });

  it("tells the owner a workspace stayed because its close failed, after the archive's own result", async () => {
    const host = createInspectingHost({});
    const { batches, archiveWithUndo } = recordArchiveBatches();
    const { toast, errors } = createFakeToast();
    const shown: string[] = [];
    const appToast: ToastApi = {
      show: (message) => {
        shown.push(String(message));
        return () => {};
      },
      copied: () => {},
      error: (message) => shown.push(`error: ${message}`),
    };
    const prs = pullRequestDeps({
      open: { w1: [openPr(318)], w2: [openPr(320)], w3: [openPr(402)] },
      answer: () => ({
        kind: "confirm",
        ticked: new Map([
          ["srv:w1", [openPr(318)]],
          ["srv:w3", [openPr(402)]],
        ]),
      }),
      failFor: ["w1"],
    });

    const ok = await archiveSelectedWorkspaces({
      workspaces: FIVE_SELECTED.slice(0, 3),
      toast,
      fallbackErrorToast: appToast,
      onArchiveStarted: vi.fn(),
      deps: {
        ...inspectingDeps({
          client: host.client,
          confirmArchiveWarnings: vi.fn(),
          archiveWithUndo,
        }),
        pullRequests: prs.pullRequests,
      },
    });

    // Both requests went out together; w2, unticked, archived as bulk does.
    expect(prs.askAgentToClose).toHaveBeenCalledTimes(2);
    expect({ ok, batches }).toEqual({ ok: false, batches: [[["w2", false]]] });
    // w1's failure reaches the owner once the Undo batch is in, not before it, where Undo would
    // replace it; w3's request is one combined line on the app's toast.
    expect(errors).toEqual(["No agent can close w1's PRs"]);
    expect(shown).toEqual(["Your agents are closing 1 PR, then archiving their workspaces"]);
  });
});
