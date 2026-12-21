import React, { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { BottomSheetModalProvider } from "@gorhom/bottom-sheet";
import { PortalProvider } from "@gorhom/portal";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NavigationContext } from "expo-router/react-navigation";
import { I18nextProvider } from "react-i18next";
import { Dimensions } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import type { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import type { WorkspaceArchiveWarning } from "@getpaseo/protocol/messages";
import { clearWorkspaceArchivePending } from "@/contexts/session-workspace-upserts";
import { CoreRegistriesProvider } from "@/core-actions/testing";
import { ToastProvider } from "@/contexts/toast-context";
import { defaultHostAppearance } from "@/hosts/appearance";
import { i18n } from "@/i18n/i18next";
import { KeyboardRoot } from "@/keyboard";
import { registerWorkspaceRouteNavigationRef } from "@/navigation/workspace-route-navigation";
import { getHostRuntimeStore, type HostRuntimeController } from "@/runtime/host-runtime";
import type { UseWorkspaceScriptsMenuPagesInput } from "@/screens/workspace/scripts";
import { WorkspaceHeaderMenuMobile } from "@/screens/workspace/workspace-header-menu";
import { ViewportProvider } from "@/shell-layout/viewport-provider";
import { useSessionStore, type Agent, type WorkspaceDescriptor } from "@/stores/session-store";
import { seedRuntimeWorkspaces, seedSessionWorkspaces } from "@/test/seed-session";
import { TURN_LIVENESS_IDLE, type TurnLiveness } from "@/timeline/turn-liveness";
import type { HostProfile } from "@/types/host-connection";
import {
  answerArchivePrConfirmation,
  getArchivePrConfirmation,
  requestArchivePrConfirmation,
} from "@/workspace/archive-pr-confirmation";
import type { ArchiveOpenPullRequest } from "@/workspace/archive-open-pr";
import { ArchivePrConfirmationSheet } from "@/workspace/archive-pr-confirmation-sheet";
import { resetArchiveCloseRequests } from "@/workspace/archive-close-request";
import { useWorkspaceArchive } from "@/workspace/use-workspace-archive";
import type { PluginWorkspacePullRequest } from "@getpaseo/plugin/client";
import { workspaceSummaryStore } from "@/plugins/workspace-summary/store";
import { workspaceRef } from "@/workspace/ref";

beforeEach(() => {
  vi.stubGlobal("React", React);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
});

const SERVER_ID = "srv-archive-hook";
const WORKSPACE_ID = "ws-archive-1";
const TARGET_WORKSPACE_REF = workspaceRef(SERVER_ID, WORKSPACE_ID);
const NOOP = () => {};
const NOOP_FALSE = () => false;
const NOOP_NULL = () => null;
const NOOP_EMPTY_STRING = () => "";
const NOOP_SCRIPTS: UseWorkspaceScriptsMenuPagesInput = {
  actions: {
    start: NOOP,
    stop: NOOP,
    restart: NOOP,
    copyUrl: NOOP,
    resolveLocalLink: NOOP_NULL,
    isStartPending: false,
    isStopPending: false,
    supportsTunnels: false,
    tunnelProviders: [],
    tunnelProvidersStatus: "idle",
    tunnelProvidersError: null,
    loadTunnelProviders: NOOP,
    openTunnel: NOOP,
    closeTunnel: NOOP,
    isOpeningTunnel: NOOP_FALSE,
    isClosingTunnel: NOOP_FALSE,
    getTunnelError: NOOP_NULL,
    getTunnelProviderLabel: NOOP_EMPTY_STRING,
  },
  scripts: [],
  liveTerminalIds: [],
  onViewTerminal: NOOP,
  onOpenUrlInBrowserTab: NOOP,
};
const TEST_NAVIGATION = {
  isFocused: () => true,
  addListener: () => NOOP,
  dispatch: NOOP,
  canGoBack: NOOP_FALSE,
} as never;
const SAFE_AREA_METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, right: 0, bottom: 0, left: 0 },
};
const FLEX_FILL_STYLE = { flex: 1 } as const;

function makeHost(): HostProfile {
  const now = "2026-12-10T00:00:00.000Z";
  return {
    serverId: SERVER_ID,
    label: "Local",
    appearance: defaultHostAppearance(),
    lifecycle: {},
    connections: [],
    preferredConnectionId: null,
    createdAt: now,
    updatedAt: now,
  };
}

function makeWorkspace(input: {
  workspaceKind: WorkspaceDescriptor["workspaceKind"];
  diffStat?: WorkspaceDescriptor["diffStat"];
  githubRuntime?: WorkspaceDescriptor["githubRuntime"];
  forge?: WorkspaceDescriptor["forge"];
}): WorkspaceDescriptor {
  return {
    ...(input.githubRuntime ? { githubRuntime: input.githubRuntime } : {}),
    ...(input.forge ? { forge: input.forge } : {}),
    createdAt: null,
    lastUserMessageAt: null,
    id: WORKSPACE_ID,
    projectId: "prj-1",
    projectDisplayName: "paseo",
    projectRootPath: "/repo/paseo",
    workspaceDirectory: "/repo/paseo/ws-1",
    projectKind: "git",
    workspaceKind: input.workspaceKind,
    name: "feature-branch",
    status: "done",
    statusEnteredAt: null,
    archivingAt: null,
    diffStat: input.diffStat ?? null,
    scripts: [],
  };
}

function makeAgent(input: { id: string; status?: Agent["status"]; turn?: TurnLiveness }): Agent {
  const now = new Date("2026-12-10T00:00:00.000Z");
  return {
    serverId: SERVER_ID,
    id: input.id,
    provider: "codex",
    status: input.status ?? "idle",
    turn:
      input.turn ??
      (input.status === "running"
        ? { phase: "open", turnId: "turn-1", startedAt: now, cancellationRequestId: null }
        : TURN_LIVENESS_IDLE),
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
    cwd: "/repo/paseo/ws-1",
    workspaceId: WORKSPACE_ID,
    model: null,
    parentAgentId: null,
    labels: {},
  };
}

function Providers({ children }: { children: ReactNode }) {
  return (
    <I18nextProvider i18n={i18n}>
      <CoreRegistriesProvider>
        <ToastProvider>{children}</ToastProvider>
      </CoreRegistriesProvider>
    </I18nextProvider>
  );
}

function MenuTestProviders({
  queryClient,
  children,
}: {
  queryClient: QueryClient;
  children: ReactNode;
}) {
  return (
    <NavigationContext.Provider value={TEST_NAVIGATION}>
      <QueryClientProvider client={queryClient}>
        <SafeAreaProvider initialMetrics={SAFE_AREA_METRICS}>
          <ViewportProvider>
            <Providers>{children}</Providers>
          </ViewportProvider>
        </SafeAreaProvider>
      </QueryClientProvider>
    </NavigationContext.Provider>
  );
}

function OverlayTestProviders({ children }: { children: ReactNode }) {
  return (
    <GestureHandlerRootView style={FLEX_FILL_STYLE}>
      <KeyboardRoot>
        <PortalProvider>
          <BottomSheetModalProvider>{children}</BottomSheetModalProvider>
        </PortalProvider>
      </KeyboardRoot>
    </GestureHandlerRootView>
  );
}

const mounted: Array<{ root: Root; container: HTMLDivElement }> = [];
const unsubscribers: Array<() => void> = [];
const summaryItems: Array<{ remove: () => void }> = [];

/** paseo-prs's Pull requests list for the test workspace: the branch's stack and linked PRs. */
function seedPluginPullRequests(pullRequests: PluginWorkspacePullRequest[]): void {
  summaryItems.push(
    workspaceSummaryStore.add(
      { serverId: SERVER_ID, pluginId: "paseo-prs", resolveText: (text) => String(text) },
      { id: "prs", workspaceId: WORKSPACE_ID, title: "Pull requests", pullRequests },
    ),
  );
}

function stackPr(
  number: number,
  overrides: Partial<PluginWorkspacePullRequest> = {},
): PluginWorkspacePullRequest {
  const url = `https://github.com/acme/shop/pull/${number}`;
  return { id: url, number, title: `PR ${number}`, url, state: "open", ...overrides };
}

afterEach(() => {
  vi.restoreAllMocks();
  for (const unsubscribe of unsubscribers.splice(0)) unsubscribe();
  for (const registration of summaryItems.splice(0)) registration.remove();
  for (const entry of mounted.splice(0)) {
    act(() => entry.root.unmount());
    entry.container.remove();
  }
  clearWorkspaceArchivePending({ serverId: SERVER_ID, workspaceId: WORKSPACE_ID });
  resetArchiveCloseRequests();
  // A sheet left open holds its archive attempt, which would swallow the next test's Archive.
  const openSheet = getArchivePrConfirmation();
  if (openSheet) answerArchivePrConfirmation(openSheet.id, { kind: "cancel" });
  act(() => {
    const runtime = getHostRuntimeStore() as unknown as {
      setHostsAndSync: (hosts: HostProfile[]) => void;
    };
    runtime.setHostsAndSync([]);
    useSessionStore.getState().clearSession(SERVER_ID);
  });
});

type ArchivePayload = Awaited<ReturnType<DaemonClient["archiveWorkspace"]>>;

const ARCHIVED: ArchivePayload = {
  requestId: "req-1",
  workspaceId: WORKSPACE_ID,
  archivedAt: "2026-12-10T00:00:00.000Z",
  error: null,
};

function blocked(warnings: WorkspaceArchiveWarning[]): ArchivePayload {
  return {
    requestId: "req-1",
    workspaceId: WORKSPACE_ID,
    archivedAt: null,
    error: warnings[0]!.message,
    warnings,
  };
}

async function mountArchiveHook(input: {
  workspaceKind: WorkspaceDescriptor["workspaceKind"];
  diffStat?: WorkspaceDescriptor["diffStat"];
  isDirty?: boolean;
  aheadOfOrigin?: number;
  agents?: Agent[];
  /** The host checks archives itself and answers inspect with these warnings. */
  hostWarnings?: WorkspaceArchiveWarning[];
  /** The host's answers to successive archive requests. Defaults to archived. */
  archiveResponses?: ArchivePayload[];
  githubRuntime?: WorkspaceDescriptor["githubRuntime"];
  forge?: WorkspaceDescriptor["forge"];
  /** Mounts the app root's archive confirmation for an open PR. */
  withPrSheet?: boolean;
  /** A host before v0.18.2, which can't queue a message behind a running turn. */
  hostCannotQueue?: boolean;
}) {
  const archiveResponses = [...(input.archiveResponses ?? [])];
  const archiveWorkspace = vi.fn(
    async (_workspaceId: string, _requestId?: string, _options?: { force?: boolean }) =>
      archiveResponses.shift() ?? ARCHIVED,
  );
  const inspectWorkspaceArchive = vi.fn(async (workspaceIds: readonly string[]) => ({
    requestId: "inspect-1",
    error: null,
    results: workspaceIds.map((workspaceId) => ({
      workspaceId,
      warnings: input.hostWarnings ?? [],
      error: null,
    })),
  }));
  const getCheckoutStatus = vi.fn(async () => ({
    cwd: "/repo/paseo/ws-1",
    requestId: "git-1",
    isGit: true,
    isPaseoOwnedWorktree: input.workspaceKind === "worktree",
    repoRoot: "/repo/paseo/ws-1",
    currentBranch: "feature-branch",
    isDirty: input.isDirty ?? false,
    baseRef: "main",
    aheadBehind: { ahead: input.aheadOfOrigin ?? 0, behind: 0 },
    aheadOfOrigin: input.aheadOfOrigin ?? 0,
    behindOfOrigin: 0,
    hasRemote: true,
    remoteUrl: "git@example.com:me/paseo.git",
    error: null,
  }));
  const sendAgentMessage = vi.fn(async () => {});
  const client = {
    isConnected: true,
    sendAgentMessage,
    getLastServerInfoMessage: () => null,
    supportsBackgroundWorkspaces: () => false,
    on: () => () => {},
    subscribeRawMessages: () => () => {},
    observeEvents: () => ({ subscribe: () => () => {}, release: async () => {} }),
    archiveWorkspace,
    undoWorkspaceArchive: vi.fn(async () => {}),
    getCheckoutStatus,
    inspectWorkspaceArchive,
  } as unknown as DaemonClient;

  const workspace = makeWorkspace({
    workspaceKind: input.workspaceKind,
    diffStat: input.diffStat,
    githubRuntime: input.githubRuntime,
    forge: input.forge,
  });

  const runtime = getHostRuntimeStore() as unknown as {
    setHostsAndSync: (hosts: HostProfile[]) => void;
    controllers: Map<string, HostRuntimeController>;
  };

  act(() => {
    runtime.setHostsAndSync([makeHost()]);
    const controller = runtime.controllers.get(SERVER_ID) as unknown as {
      updateSnapshot: (patch: Record<string, unknown>) => void;
    };
    controller?.updateSnapshot({ connectionStatus: "online", client });
    useSessionStore.getState().initializeSession(SERVER_ID, client, 1);
    useSessionStore.getState().updateSessionServerInfo(SERVER_ID, {
      serverId: SERVER_ID,
      hostname: "localhost",
      version: "0.21.0",
      features: {
        workspaceArchiveUndo: true,
        ...(input.hostWarnings ? { workspaceArchiveWarnings: true } : {}),
        ...(input.hostCannotQueue ? {} : { nonAgentMessageQueue: true }),
      },
    });
    seedSessionWorkspaces(SERVER_ID, new Map([[workspace.id, workspace]]));
    useSessionStore
      .getState()
      .setAgents(SERVER_ID, new Map((input.agents ?? []).map((agent) => [agent.id, agent])));
  });

  // The runtime's directory sync replaces the seeded agents with the mock host's, which has none,
  // at a moment the test can't control. The sheet picks its agent when it opens and again after
  // the answer, so a host that keeps the agents is put back whenever the sync drops them.
  const seeded = input.agents ?? [];
  if (input.withPrSheet && seeded.length > 0) {
    unsubscribers.push(
      useSessionStore.subscribe((state) => {
        const agents = state.sessions[SERVER_ID]?.agents;
        if (agents && agents.size === 0) {
          state.setAgents(SERVER_ID, new Map(seeded.map((agent) => [agent.id, agent])));
        }
      }),
    );
  }

  const onArchiveStarted = vi.fn();
  let trigger!: () => void;

  function Harness() {
    const controller = useWorkspaceArchive({
      serverId: SERVER_ID,
      workspaceId: WORKSPACE_ID,
      workspaceKind: input.workspaceKind,
      workspaceDirectory: workspace.workspaceDirectory,
      name: workspace.name,
      diffStat: workspace.diffStat,
      onArchiveStarted,
    });
    trigger = controller.archive;
    return null;
  }

  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(
      input.withPrSheet ? (
        <SafeAreaProvider initialMetrics={SAFE_AREA_METRICS}>
          <Providers>
            <OverlayTestProviders>
              <Harness />
              <ArchivePrConfirmationSheet />
            </OverlayTestProviders>
          </Providers>
        </SafeAreaProvider>
      ) : (
        <Providers>
          <Harness />
        </Providers>
      ),
    );
  });
  mounted.push({ root, container });

  return {
    trigger: () => trigger(),
    sendAgentMessage,
    archiveWorkspace,
    inspectWorkspaceArchive,
    getCheckoutStatus,
    onArchiveStarted,
    isListed: () =>
      useSessionStore.getState().sessions[SERVER_ID]?.workspaces.has(WORKSPACE_ID) === true,
  };
}

// FSH: archive requests carry a request id, which the background removal follow-up names.
describe("useWorkspaceArchive running-agent confirmations", () => {
  it("archives an idle local-directory workspace without prompting", async () => {
    const confirmSpy = vi.spyOn(window, "confirm");
    const { trigger, archiveWorkspace, onArchiveStarted } = await mountArchiveHook({
      workspaceKind: "local_checkout",
      agents: [makeAgent({ id: "a-idle", status: "idle" })],
    });

    await act(async () => {
      trigger();
    });

    expect(confirmSpy).not.toHaveBeenCalled();
    await expect.poll(() => archiveWorkspace.mock.calls.length).toBe(1);
    expect(onArchiveStarted).toHaveBeenCalledTimes(1);
  });

  it("prompts for a local-directory workspace with a running agent and aborts when canceled", async () => {
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(false);
    const { trigger, archiveWorkspace, onArchiveStarted } = await mountArchiveHook({
      workspaceKind: "local_checkout",
      agents: [makeAgent({ id: "a-run", status: "running" })],
    });

    await act(async () => {
      trigger();
    });

    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(confirmSpy.mock.calls[0]?.[0]).toContain('Archive "feature-branch"?');
    expect(confirmSpy.mock.calls[0]?.[0]).toContain("1 running agent will be stopped");
    expect(archiveWorkspace).not.toHaveBeenCalled();
    expect(onArchiveStarted).not.toHaveBeenCalled();
  });

  it("archives a local-directory workspace with a running agent when confirmed", async () => {
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
    const { trigger, archiveWorkspace, onArchiveStarted } = await mountArchiveHook({
      workspaceKind: "local_checkout",
      agents: [makeAgent({ id: "a-run", status: "running" })],
    });

    await act(async () => {
      trigger();
    });

    expect(confirmSpy).toHaveBeenCalledTimes(1);
    await expect.poll(() => archiveWorkspace.mock.calls.length).toBe(1);
    expect(onArchiveStarted).toHaveBeenCalledTimes(1);
  });

  it("prompts for a clean worktree when an agent is running", async () => {
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(false);
    const { trigger, archiveWorkspace } = await mountArchiveHook({
      workspaceKind: "worktree",
      isDirty: false,
      aheadOfOrigin: 0,
      agents: [makeAgent({ id: "a-run", status: "running" })],
    });

    await act(async () => {
      trigger();
    });

    await expect.poll(() => confirmSpy.mock.calls.length).toBe(1);
    expect(confirmSpy.mock.calls[0]?.[0]).toContain("1 running agent will be stopped");
    expect(archiveWorkspace).not.toHaveBeenCalled();
  });

  it("combines git risk and running-agent warnings into a single dialog for a dirty worktree", async () => {
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
    const { trigger, archiveWorkspace } = await mountArchiveHook({
      workspaceKind: "worktree",
      isDirty: true,
      aheadOfOrigin: 2,
      diffStat: { additions: 5, deletions: 1 },
      agents: [
        makeAgent({ id: "a-1", status: "running" }),
        makeAgent({ id: "a-2", status: "running" }),
      ],
    });

    await act(async () => {
      trigger();
    });

    await expect.poll(() => archiveWorkspace.mock.calls.length).toBe(1);
    expect(confirmSpy).toHaveBeenCalledTimes(1);
    const message = confirmSpy.mock.calls[0]?.[0] ?? "";
    expect(archiveWorkspace.mock.calls[0]).toEqual([
      WORKSPACE_ID,
      expect.any(String),
      { force: true },
    ]);
    expect(message).toContain("Uncommitted changes (5 added lines, 1 deleted line)");
    expect(message).toContain("2 unpushed commits");
    expect(message).toContain("2 running agents will be stopped");
  });

  it("archives the enclosing workspace from WorkspaceHeaderMenuMobile even when another workspace is active", async () => {
    const archiveWorkspace = vi.fn(async () => ({
      requestId: "req-explicit",
      workspaceId: WORKSPACE_ID,
      archivedAt: "2026-12-10T00:00:00.000Z",
      error: null,
    }));
    const client = {
      isConnected: true,
      getLastServerInfoMessage: () => null,
      supportsBackgroundWorkspaces: () => false,
      on: () => () => {},
      subscribeRawMessages: () => () => {},
      observeEvents: () => ({ subscribe: () => () => {}, release: async () => {} }),
      getDaemonConfig: async () => ({ config: {} }),
      archiveWorkspace,
      undoWorkspaceArchive: vi.fn(async () => {}),
    } as unknown as DaemonClient;

    const target = makeWorkspace({ workspaceKind: "local_checkout" });
    const other: WorkspaceDescriptor = {
      ...target,
      id: "ws-other",
      workspaceDirectory: "/repo/paseo/ws-other",
      name: "other-branch",
    };

    const unregisterNavRef = registerWorkspaceRouteNavigationRef({
      addListener: () => () => {},
      isReady: () => true,
      getCurrentRoute: () => ({
        name: "workspace/[workspaceId]/index",
        params: { serverId: SERVER_ID, workspaceId: other.id },
      }),
    } as never);

    const runtime = getHostRuntimeStore() as unknown as {
      setHostsAndSync: (hosts: HostProfile[]) => void;
      controllers: Map<string, HostRuntimeController>;
    };
    await page.viewport(1280, 800);
    await expect.poll(() => Dimensions.get("window").width).toBe(1280);

    act(() => {
      runtime.setHostsAndSync([makeHost()]);
      const controller = runtime.controllers.get(SERVER_ID) as unknown as {
        updateSnapshot: (patch: Record<string, unknown>) => void;
      };
      controller?.updateSnapshot({ connectionStatus: "online", client });
      useSessionStore.getState().initializeSession(SERVER_ID, client, 1);
      useSessionStore.getState().updateSessionServerInfo(SERVER_ID, {
        serverId: SERVER_ID,
        hostname: "localhost",
        version: "0.21.0",
        features: { workspaceArchiveUndo: true },
      });
      seedRuntimeWorkspaces(
        SERVER_ID,
        new Map([
          [target.id, target],
          [other.id, other],
        ]),
      );
      useSessionStore.getState().setAgents(SERVER_ID, new Map());
    });

    const queryClient = new QueryClient();
    const container = document.createElement("div");
    container.style.cssText =
      "width:390px;height:844px;display:flex;flex-direction:column;position:relative;";
    document.body.appendChild(container);
    const root = createRoot(container);
    mounted.push({ root, container });

    try {
      act(() => {
        root.render(
          <MenuTestProviders queryClient={queryClient}>
            <OverlayTestProviders>
              <WorkspaceHeaderMenuMobile
                workspace={TARGET_WORKSPACE_REF}
                scripts={NOOP_SCRIPTS}
                showCreateBrowserTab={false}
                createTerminalDisabled={false}
                canReopenClosedTab={false}
                onReopenClosedTab={NOOP}
                onCreateTerminalWithProfile={NOOP}
                onCreateBrowser={NOOP}
                currentBranchName={null}
                showWorkspaceSetup={false}
                importAgentDisabled={false}
                copyPathDisabled={false}
                onOpenImportSheet={NOOP}
                onCopyWorkspacePath={NOOP}
                onCopyBranchName={NOOP}
                onOpenSetupTab={NOOP}
              />
            </OverlayTestProviders>
          </MenuTestProviders>,
        );
      });

      await page.getByTestId("workspace-header-menu-trigger").click();
      expect(useSessionStore.getState().sessions[SERVER_ID]?.workspaces.get(WORKSPACE_ID)?.id).toBe(
        WORKSPACE_ID,
      );
      await page.getByTestId("workspace-header-archive-workspace").click();

      await expect.poll(() => archiveWorkspace.mock.calls.length).toBe(1);
      expect(archiveWorkspace).toHaveBeenCalledWith(WORKSPACE_ID, expect.any(String));
    } finally {
      unregisterNavRef();
      queryClient.clear();
    }
  });
});

const DIRTY_WORKTREE: WorkspaceArchiveWarning = {
  code: "worktree.uncommitted_changes",
  params: { files: 3, additions: 5, deletions: 1 },
  message: "3 files have uncommitted changes that will be deleted.",
};
const PLUGIN_WARNING: WorkspaceArchiveWarning = {
  code: "container.running",
  message: "Container api-dev is running and will be stopped.",
  plugin: { id: "docker", name: "Docker" },
};

describe("useWorkspaceArchive on a host that checks archives", () => {
  it("archives without asking when the host finds nothing to lose", async () => {
    const confirmSpy = vi.spyOn(window, "confirm");
    const hook = await mountArchiveHook({
      workspaceKind: "worktree",
      isDirty: true,
      hostWarnings: [],
      agents: [makeAgent({ id: "a-run", status: "running" })],
    });

    await act(async () => {
      hook.trigger();
    });

    await expect.poll(() => hook.archiveWorkspace.mock.calls.length).toBe(1);
    expect({
      confirms: confirmSpy.mock.calls.length,
      inspected: hook.inspectWorkspaceArchive.mock.calls,
      checkoutStatusReads: hook.getCheckoutStatus.mock.calls.length,
      archive: hook.archiveWorkspace.mock.calls[0],
    }).toEqual({
      confirms: 0,
      inspected: [[[WORKSPACE_ID]]],
      checkoutStatusReads: 0,
      archive: [WORKSPACE_ID, expect.any(String)],
    });
  });

  it("lists the host's warnings and changes nothing when canceled", async () => {
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(false);
    const hook = await mountArchiveHook({
      workspaceKind: "local_checkout",
      hostWarnings: [DIRTY_WORKTREE, PLUGIN_WARNING],
    });

    await act(async () => {
      hook.trigger();
    });

    await expect.poll(() => confirmSpy.mock.calls.length).toBe(1);
    expect({
      message: confirmSpy.mock.calls[0]?.[0],
      archives: hook.archiveWorkspace.mock.calls.length,
      archiveStarted: hook.onArchiveStarted.mock.calls.length,
      listed: hook.isListed(),
    }).toEqual({
      message: [
        'Archive "feature-branch"?',
        "",
        "3 uncommitted files will be permanently deleted (5 added lines, 1 deleted line)",
        "Docker: Container api-dev is running and will be stopped.",
      ].join("\n"),
      archives: 0,
      archiveStarted: 0,
      listed: true,
    });
  });

  it("forces the archive once the user confirms the host's warnings", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const hook = await mountArchiveHook({
      workspaceKind: "worktree",
      hostWarnings: [DIRTY_WORKTREE],
    });

    await act(async () => {
      hook.trigger();
    });

    await expect.poll(() => hook.archiveWorkspace.mock.calls.length).toBe(1);
    expect(hook.archiveWorkspace.mock.calls[0]).toEqual([
      WORKSPACE_ID,
      expect.any(String),
      { force: true },
    ]);
  });

  it("puts the row back and asks again when the host blocks an archive that inspected clean", async () => {
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
    const hook = await mountArchiveHook({
      workspaceKind: "worktree",
      hostWarnings: [],
      archiveResponses: [blocked([DIRTY_WORKTREE])],
    });

    await act(async () => {
      hook.trigger();
    });

    await expect.poll(() => hook.archiveWorkspace.mock.calls.length).toBe(2);
    expect({
      message: confirmSpy.mock.calls[0]?.[0],
      archives: hook.archiveWorkspace.mock.calls,
    }).toEqual({
      message: [
        'Archive "feature-branch"?',
        "",
        "3 uncommitted files will be permanently deleted (5 added lines, 1 deleted line)",
      ].join("\n"),
      archives: [
        [WORKSPACE_ID, expect.any(String)],
        [WORKSPACE_ID, expect.any(String), { force: true }],
      ],
    });
  });

  it("keeps the row when the user cancels the warnings from a blocked archive", async () => {
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(false);
    const hook = await mountArchiveHook({
      workspaceKind: "worktree",
      hostWarnings: [],
      archiveResponses: [blocked([DIRTY_WORKTREE])],
    });

    await act(async () => {
      hook.trigger();
    });

    await expect.poll(() => confirmSpy.mock.calls.length).toBe(1);
    expect({
      archives: hook.archiveWorkspace.mock.calls.length,
      listed: hook.isListed(),
      errorToast: document.body.textContent?.includes(DIRTY_WORKTREE.message),
    }).toEqual({ archives: 1, listed: true, errorToast: false });
  });

  it("says on the toast when the host archived but could not remove the directory", async () => {
    const hook = await mountArchiveHook({
      workspaceKind: "worktree",
      hostWarnings: [],
      archiveResponses: [
        { ...ARCHIVED, directoryLeftBehind: { path: "/repo/paseo/ws-1", reason: "EBUSY" } },
      ],
    });

    await act(async () => {
      hook.trigger();
    });

    await expect
      .poll(() => document.body.textContent ?? "")
      .toContain("Workspace archived. Its folder is still on disk: /repo/paseo/ws-1");
  });
});

describe("useWorkspaceArchive on a host that does not check archives", () => {
  it("keeps the app's own git check and never asks the host to inspect", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const hook = await mountArchiveHook({ workspaceKind: "worktree", isDirty: true });

    await act(async () => {
      hook.trigger();
    });

    await expect.poll(() => hook.archiveWorkspace.mock.calls.length).toBe(1);
    expect({
      inspected: hook.inspectWorkspaceArchive.mock.calls.length,
      checkoutStatusReads: hook.getCheckoutStatus.mock.calls.length,
    }).toEqual({ inspected: 0, checkoutStatusReads: 1 });
  });
});

const OPEN_PR: WorkspaceDescriptor["githubRuntime"] = {
  pullRequest: {
    number: 318,
    url: "https://github.com/acme/shop/pull/318",
    title: "feat(product): warranty badge",
    state: "open",
    baseRefName: "main",
    headRefName: "feature-branch",
    isMerged: false,
    checksStatus: "failure",
  },
};

// SPEC-015 A4: with the branch PR open, archive asks in the app's own sheet.
describe("useWorkspaceArchive with an open PR", () => {
  it("archives with force and leaves the PR when nothing is ticked (A4-s1, s4)", async () => {
    const confirmSpy = vi.spyOn(window, "confirm");
    const hook = await mountArchiveHook({
      workspaceKind: "worktree",
      hostWarnings: [DIRTY_WORKTREE],
      githubRuntime: OPEN_PR,
      agents: [makeAgent({ id: "a-done" })],
      withPrSheet: true,
    });

    await act(async () => {
      hook.trigger();
    });

    await expect.element(page.getByTestId("archive-pr-confirmation-pr-318")).toBeVisible();
    expect(document.body.textContent).toContain(
      "3 uncommitted files will be permanently deleted (5 added lines, 1 deleted line)",
    );
    expect(document.body.textContent).toContain("Tick a PR to have your agent close it first.");
    await page.getByTestId("archive-pr-confirmation-confirm").click();

    await expect.poll(() => hook.archiveWorkspace.mock.calls.length).toBe(1);
    expect({
      confirms: confirmSpy.mock.calls.length,
      archive: hook.archiveWorkspace.mock.calls[0],
      messages: hook.sendAgentMessage.mock.calls.length,
    }).toEqual({
      confirms: 0,
      archive: [WORKSPACE_ID, expect.any(String), { force: true }],
      messages: 0,
    });
  });

  it("asks the agent to close the ticked PR, then archive, and archives nothing itself (A4-s2)", async () => {
    const hook = await mountArchiveHook({
      workspaceKind: "worktree",
      hostWarnings: [],
      githubRuntime: OPEN_PR,
      agents: [makeAgent({ id: "a-done" })],
      withPrSheet: true,
    });

    await act(async () => {
      hook.trigger();
    });

    await page.getByTestId("archive-pr-confirmation-pr-318").click();
    await expect
      .element(page.getByTestId("archive-pr-confirmation-confirm"))
      .toHaveTextContent("Close 1 PR, then archive");
    expect(document.body.textContent).toContain(
      "Your agent closes it, then archives this workspace.",
    );
    await page.getByTestId("archive-pr-confirmation-confirm").click();

    await expect.poll(() => hook.sendAgentMessage.mock.calls.length).toBe(1);
    const [agentId, message, options] = hook.sendAgentMessage.mock.calls[0] as unknown as [
      string,
      string,
      unknown,
    ];
    // Queued behind a running turn, not interrupting it.
    expect(options).toEqual({ activeTurnBehavior: "queue" });
    expect({ agentId, archives: hook.archiveWorkspace.mock.calls.length }).toEqual({
      agentId: "a-done",
      archives: 0,
    });
    expect(message).toContain("`gh pr close https://github.com/acme/shop/pull/318`");
    // The host found nothing to warn about, so the agent's archive keeps the host's check.
    expect(message).toContain(`workspaceId \`${WORKSPACE_ID}\`, without force.`);
    expect(message).not.toContain("force: true");
  });

  it("turns the checkbox off without an agent in the workspace (A4-s5)", async () => {
    const hook = await mountArchiveHook({
      workspaceKind: "worktree",
      hostWarnings: [],
      githubRuntime: OPEN_PR,
      withPrSheet: true,
    });

    await act(async () => {
      hook.trigger();
    });

    await expect.element(page.getByTestId("archive-pr-confirmation-pr-318")).toBeDisabled();
    expect(document.body.textContent).toContain(
      "No agent in this workspace to close it. Open it to close it on GitHub.",
    );
    // Only the checkbox row dims: Open is what the hint points to, so it must look enabled.
    // Walk up to the row both share, so the sheet's own fade-in doesn't count.
    const checkbox = document.querySelector<HTMLElement>(
      '[data-testid="archive-pr-confirmation-pr-318"]',
    );
    const open = document.querySelector<HTMLElement>(
      '[data-testid="archive-pr-confirmation-open-318"]',
    );
    let row = checkbox?.parentElement ?? null;
    expect(open).not.toBeNull();
    while (row && !row.contains(open)) row = row.parentElement;
    const dimmedWithinRow = (node: HTMLElement | null) => {
      let dimmed = false;
      for (let at = node; at && at !== row; at = at.parentElement) {
        if (Number(getComputedStyle(at).opacity) < 1) dimmed = true;
      }
      return dimmed || Number(getComputedStyle(row as HTMLElement).opacity) < 1;
    };
    expect(row).not.toBeNull();
    expect(dimmedWithinRow(checkbox)).toBe(true);
    expect(dimmedWithinRow(open)).toBe(false);
    await page.getByTestId("archive-pr-confirmation-cancel").click();
    await expect
      .poll(() => document.querySelector('[data-testid="archive-pr-confirmation-confirm"]'))
      .toBeNull();
    expect(hook.archiveWorkspace.mock.calls.length).toBe(0);
  });
});

describe("useWorkspaceArchive with an open PR, more paths", () => {
  const AGENT = () => makeAgent({ id: "a-done" });

  async function openSheet(hook: Awaited<ReturnType<typeof mountArchiveHook>>) {
    await act(async () => {
      hook.trigger();
    });
    await expect.element(page.getByTestId("archive-pr-confirmation-confirm")).toBeVisible();
  }

  async function tickAndConfirm() {
    await page.getByTestId("archive-pr-confirmation-pr-318").click();
    await page.getByTestId("archive-pr-confirmation-confirm").click();
  }

  it("tells the agent to force the archive when the owner saw warnings", async () => {
    const hook = await mountArchiveHook({
      workspaceKind: "worktree",
      hostWarnings: [DIRTY_WORKTREE],
      githubRuntime: OPEN_PR,
      agents: [AGENT()],
      withPrSheet: true,
    });
    await openSheet(hook);
    await tickAndConfirm();

    await expect.poll(() => hook.sendAgentMessage.mock.calls.length).toBe(1);
    const [, message] = hook.sendAgentMessage.mock.calls[0] as unknown as [string, string];
    expect(message).toContain(`workspaceId \`${WORKSPACE_ID}\`, force: true`);
    expect(hook.archiveWorkspace.mock.calls.length).toBe(0);
  });

  it("sends the close once when the owner confirms it twice", async () => {
    const hook = await mountArchiveHook({
      workspaceKind: "worktree",
      hostWarnings: [],
      githubRuntime: OPEN_PR,
      agents: [AGENT()],
      withPrSheet: true,
    });
    await openSheet(hook);
    await tickAndConfirm();
    await expect.poll(() => hook.sendAgentMessage.mock.calls.length).toBe(1);
    await expect
      .poll(() => document.body.textContent ?? "")
      .toContain("Your agent is closing the PR, then archiving this workspace");

    await openSheet(hook);
    await tickAndConfirm();
    await expect
      .poll(() => document.body.textContent ?? "")
      .toContain("Your agent is already closing the PR");
    expect(hook.sendAgentMessage.mock.calls.length).toBe(1);
  });

  it("keeps the close-sent toast up past the 2.2 s default, so Open agent can be reached", async () => {
    const hook = await mountArchiveHook({
      workspaceKind: "worktree",
      hostWarnings: [],
      githubRuntime: OPEN_PR,
      agents: [AGENT()],
      withPrSheet: true,
    });
    await openSheet(hook);
    await tickAndConfirm();
    await expect
      .poll(() => document.body.textContent ?? "")
      .toContain("Your agent is closing the PR, then archiving this workspace");

    await new Promise((resolve) => setTimeout(resolve, 3000));
    expect(document.body.textContent).toContain(
      "Your agent is closing the PR, then archiving this workspace",
    );
  });

  it("reports a failed send and archives nothing", async () => {
    const hook = await mountArchiveHook({
      workspaceKind: "worktree",
      hostWarnings: [],
      githubRuntime: OPEN_PR,
      agents: [AGENT()],
      withPrSheet: true,
    });
    hook.sendAgentMessage.mockRejectedValueOnce(new Error("Agent is gone"));
    await openSheet(hook);
    await tickAndConfirm();

    await expect.poll(() => document.body.textContent ?? "").toContain("Agent is gone");
    expect(hook.archiveWorkspace.mock.calls.length).toBe(0);
  });

  it("keeps the sheet open when Open shows the PR", async () => {
    const openSpy = vi.spyOn(window, "open").mockReturnValue(null);
    const hook = await mountArchiveHook({
      workspaceKind: "worktree",
      hostWarnings: [],
      githubRuntime: OPEN_PR,
      agents: [AGENT()],
      withPrSheet: true,
    });
    await openSheet(hook);
    await page.getByTestId("archive-pr-confirmation-open-318").click();

    await expect
      .poll(() => openSpy.mock.calls[0]?.[0])
      .toBe("https://github.com/acme/shop/pull/318");
    await expect.element(page.getByTestId("archive-pr-confirmation-confirm")).toBeVisible();
    expect(hook.archiveWorkspace.mock.calls.length).toBe(0);
  });

  it("asks again in the sheet when the host blocks an archive that inspected clean", async () => {
    const hook = await mountArchiveHook({
      workspaceKind: "worktree",
      hostWarnings: [],
      archiveResponses: [blocked([DIRTY_WORKTREE])],
      githubRuntime: OPEN_PR,
      agents: [AGENT()],
      withPrSheet: true,
    });
    await openSheet(hook);
    await page.getByTestId("archive-pr-confirmation-confirm").click();

    await expect
      .poll(() => document.body.textContent ?? "")
      .toContain("3 uncommitted files will be permanently deleted");
    await page.getByTestId("archive-pr-confirmation-confirm").click();
    await expect.poll(() => hook.archiveWorkspace.mock.calls.length).toBe(2);
    expect(hook.archiveWorkspace.mock.calls[1]).toEqual([
      WORKSPACE_ID,
      expect.any(String),
      { force: true },
    ]);
  });

  it("starts each sheet with nothing ticked", async () => {
    const hook = await mountArchiveHook({
      workspaceKind: "worktree",
      hostWarnings: [],
      githubRuntime: OPEN_PR,
      agents: [AGENT()],
      withPrSheet: true,
    });
    await openSheet(hook);
    await page.getByTestId("archive-pr-confirmation-pr-318").click();
    await expect
      .element(page.getByTestId("archive-pr-confirmation-confirm"))
      .toHaveTextContent("Close 1 PR, then archive");
    await page.getByTestId("archive-pr-confirmation-cancel").click();
    await expect
      .poll(() => document.querySelector('[data-testid="archive-pr-confirmation-confirm"]'))
      .toBeNull();

    await openSheet(hook);
    await expect
      .element(page.getByTestId("archive-pr-confirmation-confirm"))
      .toHaveTextContent("Archive");
    await expect.element(page.getByTestId("archive-pr-confirmation-pr-318")).not.toBeChecked();
  });

  it("speaks of merge requests on GitLab", async () => {
    const hook = await mountArchiveHook({
      workspaceKind: "worktree",
      hostWarnings: [],
      forge: "gitlab",
      githubRuntime: {
        pullRequest: {
          ...OPEN_PR!.pullRequest!,
          number: 7,
          url: "https://gitlab.com/acme/shop/-/merge_requests/7",
        },
      },
      agents: [AGENT()],
      withPrSheet: true,
    });
    await openSheet(hook);
    await page.getByTestId("archive-pr-confirmation-pr-7").click();

    await expect
      .element(page.getByTestId("archive-pr-confirmation-confirm"))
      .toHaveTextContent("Close 1 MR, then archive");
    const text = document.body.textContent ?? "";
    expect(text).toContain("Open merge requests");
    expect(text).toContain("!7 feat(product): warranty badge");
  });
});

// COMPAT(workspaceArchiveWarnings): hosts before v0.22.0, where the app checks the worktree itself.
describe("useWorkspaceArchive with an open PR on a host that does not check archives", () => {
  it("forces the archive of a dirty worktree when nothing is ticked", async () => {
    const hook = await mountArchiveHook({
      workspaceKind: "worktree",
      isDirty: true,
      githubRuntime: OPEN_PR,
      agents: [makeAgent({ id: "a-done" })],
      withPrSheet: true,
    });
    await act(async () => {
      hook.trigger();
    });

    await expect.element(page.getByTestId("archive-pr-confirmation-pr-318")).toBeVisible();
    expect(document.body.textContent).toContain("Uncommitted changes");
    await page.getByTestId("archive-pr-confirmation-confirm").click();

    await expect.poll(() => hook.archiveWorkspace.mock.calls.length).toBe(1);
    expect(hook.archiveWorkspace.mock.calls[0]).toEqual([
      WORKSPACE_ID,
      expect.any(String),
      { force: true },
    ]);
  });

  it("asks in the sheet for a checkout outside a worktree, and doesn't force", async () => {
    const hook = await mountArchiveHook({
      workspaceKind: "local_checkout",
      githubRuntime: OPEN_PR,
      agents: [makeAgent({ id: "a-done" })],
      withPrSheet: true,
    });
    await act(async () => {
      hook.trigger();
    });

    await expect.element(page.getByTestId("archive-pr-confirmation-pr-318")).toBeVisible();
    await page.getByTestId("archive-pr-confirmation-confirm").click();

    await expect.poll(() => hook.archiveWorkspace.mock.calls.length).toBe(1);
    expect(hook.archiveWorkspace.mock.calls[0]?.[2]?.force ?? false).toBe(false);
  });
});

// SPEC-015 A4-s3: the checklist lists every open PR Overview lists, the stack and linked PRs too.
describe("useWorkspaceArchive with a stack of open PRs", () => {
  it("asks the agent to close the two ticked PRs of three in one message and archives nothing", async () => {
    seedPluginPullRequests([
      stackPr(318, { facts: "2 failing", tone: "danger" }),
      stackPr(319, { facts: "review requested" }),
      stackPr(320, { facts: "checks running" }),
    ]);
    const hook = await mountArchiveHook({
      workspaceKind: "worktree",
      hostWarnings: [],
      githubRuntime: OPEN_PR,
      agents: [makeAgent({ id: "a-done" })],
      withPrSheet: true,
    });
    await act(async () => {
      hook.trigger();
    });

    await expect.element(page.getByTestId("archive-pr-confirmation-pr-320")).toBeVisible();
    // The branch PR shows once, as the plugin lists it.
    expect(
      document.querySelectorAll('[data-testid="archive-pr-confirmation-pr-318"]'),
    ).toHaveLength(1);
    await page.getByTestId("archive-pr-confirmation-pr-318").click();
    await page.getByTestId("archive-pr-confirmation-pr-320").click();
    await expect
      .element(page.getByTestId("archive-pr-confirmation-confirm"))
      .toHaveTextContent("Close 2 PRs, then archive");
    await page.getByTestId("archive-pr-confirmation-confirm").click();

    await expect.poll(() => hook.sendAgentMessage.mock.calls.length).toBe(1);
    const [, message] = hook.sendAgentMessage.mock.calls[0] as unknown as [string, string];
    expect(message).toContain("`gh pr close https://github.com/acme/shop/pull/318`");
    expect(message).toContain("`gh pr close https://github.com/acme/shop/pull/320`");
    expect(message).not.toContain("pull/319");
    expect(hook.archiveWorkspace.mock.calls.length).toBe(0);
  });

  it("closes a linked PR in another repository by its URL", async () => {
    seedPluginPullRequests([
      stackPr(58, {
        repo: "paseo-prs",
        url: "https://github.com/acme/paseo-prs/pull/58",
        title: "feat: badge plugin hook",
      }),
    ]);
    const hook = await mountArchiveHook({
      workspaceKind: "worktree",
      hostWarnings: [],
      githubRuntime: OPEN_PR,
      agents: [makeAgent({ id: "a-done" })],
      withPrSheet: true,
    });
    await act(async () => {
      hook.trigger();
    });

    await expect.element(page.getByTestId("archive-pr-confirmation-pr-58")).toBeVisible();
    expect(document.body.textContent).toContain("paseo-prs#58 feat: badge plugin hook");
    await page.getByTestId("archive-pr-confirmation-pr-58").click();
    await page.getByTestId("archive-pr-confirmation-confirm").click();

    await expect.poll(() => hook.sendAgentMessage.mock.calls.length).toBe(1);
    const [, message] = hook.sendAgentMessage.mock.calls[0] as unknown as [string, string];
    expect(message).toContain(
      "Close PR paseo-prs#58 (https://github.com/acme/paseo-prs/pull/58) with " +
        "`gh pr close https://github.com/acme/paseo-prs/pull/58`.",
    );
    expect(message).not.toContain("pull/318");
    expect(hook.archiveWorkspace.mock.calls.length).toBe(0);
  });
});

describe("useWorkspaceArchive's close request, kept honest", () => {
  async function openAndTick(hook: Awaited<ReturnType<typeof mountArchiveHook>>) {
    await act(async () => {
      hook.trigger();
    });
    await expect.element(page.getByTestId("archive-pr-confirmation-pr-318")).toBeVisible();
    await page.getByTestId("archive-pr-confirmation-pr-318").click();
  }

  it("asks to update a host that can't queue the message, instead of failing on send", async () => {
    const hook = await mountArchiveHook({
      workspaceKind: "worktree",
      hostWarnings: [],
      githubRuntime: OPEN_PR,
      agents: [makeAgent({ id: "a-done" })],
      withPrSheet: true,
      hostCannotQueue: true,
    });
    await act(async () => {
      hook.trigger();
    });

    await expect.element(page.getByTestId("archive-pr-confirmation-pr-318")).toBeDisabled();
    expect(document.body.textContent).toContain(
      "Update Paseo on this host so your agent can close PRs here.",
    );
    await page.getByTestId("archive-pr-confirmation-confirm").click();
    await expect.poll(() => hook.archiveWorkspace.mock.calls.length).toBe(1);
    expect(hook.sendAgentMessage.mock.calls.length).toBe(0);
  });

  it("doesn't send the close again while the agent's turn still runs, a minute on", async () => {
    const realNow = Date.now.bind(Date);
    let offsetMs = 0;
    vi.spyOn(Date, "now").mockImplementation(() => realNow() + offsetMs);
    const running = makeAgent({ id: "a-done", status: "running" });
    const hook = await mountArchiveHook({
      workspaceKind: "worktree",
      hostWarnings: [],
      githubRuntime: OPEN_PR,
      agents: [running],
      withPrSheet: true,
    });
    await openAndTick(hook);
    await page.getByTestId("archive-pr-confirmation-confirm").click();
    await expect.poll(() => hook.sendAgentMessage.mock.calls.length).toBe(1);

    // Two minutes on, the queued close still waits behind the running turn.
    offsetMs = 120_000;
    await openAndTick(hook);
    await page.getByTestId("archive-pr-confirmation-confirm").click();
    await expect
      .poll(() => document.body.textContent ?? "")
      .toContain("Your agent is already closing the PR");
    expect(hook.sendAgentMessage.mock.calls.length).toBe(1);

    // The turn ended without archiving (it couldn't close the PR): the next confirm sends again.
    act(() => {
      useSessionStore
        .getState()
        .setAgents(SERVER_ID, new Map([["a-done", makeAgent({ id: "a-done" })]]));
    });
    await openAndTick(hook);
    await page.getByTestId("archive-pr-confirmation-confirm").click();
    await expect.poll(() => hook.sendAgentMessage.mock.calls.length).toBe(2);
  });

  it("says there's no agent when it was archived while the sheet was open", async () => {
    const hook = await mountArchiveHook({
      workspaceKind: "worktree",
      hostWarnings: [],
      githubRuntime: OPEN_PR,
      agents: [makeAgent({ id: "a-done" })],
      withPrSheet: true,
    });
    await openAndTick(hook);
    act(() => {
      useSessionStore
        .getState()
        .setAgents(
          SERVER_ID,
          new Map([["a-done", { ...makeAgent({ id: "a-done" }), archivedAt: new Date() }]]),
        );
    });
    await page.getByTestId("archive-pr-confirmation-confirm").click();

    await expect
      .poll(() => document.body.textContent ?? "")
      .toContain("No agent in this workspace to close it. Open it to close it on GitHub.");
    expect({
      messages: hook.sendAgentMessage.mock.calls.length,
      archives: hook.archiveWorkspace.mock.calls.length,
    }).toEqual({ messages: 0, archives: 0 });
  });
});

// SPEC-015 A4-s6: a bulk archive's sheet groups the PRs under each workspace.
describe("ArchivePrConfirmationSheet for a bulk archive", () => {
  function row(number: number): ArchiveOpenPullRequest {
    const url = `https://github.com/acme/shop/pull/${number}`;
    return {
      key: url,
      number,
      url,
      forge: "github",
      ref: `#${number}`,
      title: `PR ${number}`,
      facts: "",
      tone: "muted",
    };
  }

  it("ticks per workspace, and a workspace without an agent can't be ticked", async () => {
    await mountArchiveHook({ workspaceKind: "worktree", withPrSheet: true });
    const decision = requestArchivePrConfirmation({
      title: "Archive 3 workspaces?",
      reasons: ["Fix cart rounding: 1 running agent will be stopped"],
      groups: [
        { key: "srv:badge", heading: "Warranty badge", pullRequests: [row(318)], closeBlock: null },
        {
          key: "srv:cart",
          heading: "Fix cart rounding",
          pullRequests: [row(402)],
          closeBlock: "noAgent",
        },
      ],
    });

    await expect.element(page.getByTestId("archive-pr-confirmation-pr-402")).toBeDisabled();
    const text = document.body.textContent ?? "";
    expect(text).toContain("Archive 3 workspaces?");
    expect(text).toContain("Warranty badge");
    expect(text).toContain("No agent in this workspace to close it.");
    await page.getByTestId("archive-pr-confirmation-pr-318").click();
    await expect
      .element(page.getByTestId("archive-pr-confirmation-confirm"))
      .toHaveTextContent("Close 1 PR, then archive");
    await page.getByTestId("archive-pr-confirmation-confirm").click();

    const answer = await decision;
    expect(answer.kind === "confirm" ? [...answer.ticked.keys()] : answer.kind).toEqual([
      "srv:badge",
    ]);
  });
});
